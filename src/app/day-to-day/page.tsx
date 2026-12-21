import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { FinanceSectionTabs } from "@/components/FinanceSectionTabs";
import CategoryPieChart from "@/components/CategoryPieChart";
import AccountQuickTabs from "@/components/AccountQuickTabs";
import { getAccounts } from "@/lib/accounts";
import { getAllDdCategories } from "@/lib/ddCategories";
import { getTransactionsForAccount } from "@/lib/transactions";
import {
  getAllMonthSummaries,
  getExpensesForMonth,
  getIncomeForMonth,
  totalForMonth,
  totalPaidForMonth,
} from "@/lib/expenses";
import { accountNetByPeriod, buildPeriodChain, type PeriodNet } from "@/lib/periods";
import { getReceivablesForTransactions } from "@/lib/receivables";
import {
  CATEGORY_LABELS,
  computePendingAccountNet,
  topLevelCategoryId,
  transactionAccountDelta,
  type Currency,
} from "@/lib/types";
import {
  addMonths,
  currentMonth,
  formatMonth,
  formatMoney,
  formatSignedMoney,
  inputValueToMonth,
  monthDateRange,
  monthToInputValue,
} from "@/lib/format";
import { todayStr } from "@/lib/date";
import DiaryEntryCard from "./DiaryEntryCard";
import SpendingCalendar from "./SpendingCalendar";
import { AmountVisibilityProvider, MaskedAmount, VisibilityMasterToggle } from "@/components/AmountVisibility";

export const dynamic = "force-dynamic";

export default async function DayToDayPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; account?: string }>;
}) {
  const params = await searchParams;
  const month = params.month ? inputValueToMonth(params.month) : currentMonth();
  const [monthStart, monthEnd] = monthDateRange(month);
  const monthInputValue = monthToInputValue(month);
  const monthKey = month.slice(0, 7);

  const [accounts, categories] = await Promise.all([getAccounts(), getAllDdCategories()]);
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const categoriesById = new Map(categories.map((c) => [c.id, c]));

  const selectedAccountId =
    params.account && accountsById.has(params.account) ? params.account : (accounts[0]?.id ?? null);
  const selectedAccount = selectedAccountId ? (accountsById.get(selectedAccountId) ?? null) : null;

  // Everything below — planned expenses, income, carry-over, 10-day
  // periods, balance, pie charts, diary — is scoped to this one account.
  const [accountTransactions, plannedExpenses, income, monthSummaries] = await Promise.all([
    selectedAccountId ? getTransactionsForAccount(selectedAccountId) : Promise.resolve([]),
    selectedAccountId ? getExpensesForMonth(month, selectedAccountId) : Promise.resolve([]),
    selectedAccountId ? getIncomeForMonth(month, selectedAccountId) : Promise.resolve(15000),
    selectedAccountId ? getAllMonthSummaries(selectedAccountId) : Promise.resolve([]),
  ]);

  const accountDiaryTransactions = accountTransactions.filter(
    (tx) => tx.date >= monthStart && tx.date <= monthEnd
  );

  // Every currently-outstanding "People Owe Me" split tied to an expense
  // paid from this account — used both for the diary's per-entry badge
  // and for the account-wide "owed to you" total on the Balance card.
  const expenseTransactionIds = accountTransactions.filter((tx) => tx.type === "expense").map((tx) => tx.id);
  const receivables = await getReceivablesForTransactions(expenseTransactionIds);
  const outstandingReceivables = receivables.filter((r) => r.status === "outstanding");
  // The income transactions logged when someone paid you back, and how
  // much of each expense was someone else's share (owed now or already
  // repaid) — both are left out of the spending budget below.
  const repaymentTxIds = new Set(
    receivables.filter((r) => r.status === "paid_back" && r.paidTransactionId).map((r) => r.paidTransactionId!)
  );
  const othersShareByTx = new Map<string, number>();
  for (const r of receivables) {
    othersShareByTx.set(r.transactionId, (othersShareByTx.get(r.transactionId) ?? 0) + r.amount);
  }
  const outstandingByTx = new Map<string, number>();
  for (const r of outstandingReceivables) {
    outstandingByTx.set(r.transactionId, (outstandingByTx.get(r.transactionId) ?? 0) + r.amount);
  }
  const totalOutstandingOwed = outstandingReceivables.reduce((sum, r) => sum + r.amount, 0);

  function pieDataFor(type: "expense" | "income") {
    const byTopCategory = new Map<string, number>();
    for (const tx of accountDiaryTransactions) {
      if (tx.type !== type || tx.accountId !== selectedAccountId) continue;
      if (!tx.categoryId) continue;
      const topId = topLevelCategoryId(tx.categoryId, categoriesById);
      if (!topId) continue;
      byTopCategory.set(topId, (byTopCategory.get(topId) ?? 0) + tx.amount);
    }
    return Array.from(byTopCategory.entries())
      .map(([catId, amount]) => ({ label: categoriesById.get(catId)?.name ?? "Other", value: amount }))
      .sort((a, b) => b.value - a.value);
  }
  const expensePieData = pieDataFor("expense");
  const incomePieData = pieDataFor("income");

  const totalExpensesForMonth = accountDiaryTransactions
    .filter((tx) => tx.type === "expense")
    .reduce((sum, tx) => sum + tx.amount, 0);

  const monthlyLeftover = income - totalForMonth(plannedExpenses);
  const monthlyPaidLeftover = income - totalPaidForMonth(plannedExpenses);

  // Chain every 10-day period (resetting on the 1st/11th/21st) from the
  // earliest month with any activity through the viewed month, so each
  // period's leftover — surplus or deficit — rolls into the next instead
  // of resetting to a flat allowance every 10 days. Both the planned
  // leftover and the transaction net are this account's own, so a good or
  // bad month in one account never bleeds into another's budget.
  const plannedLeftoverByMonth = new Map(monthSummaries.map((s) => [s.month.slice(0, 7), s.leftover]));
  plannedLeftoverByMonth.set(monthKey, monthlyLeftover);
  // Same chain, but seeded with only what's actually been paid — mirrors
  // the real bank balance instead of the optimistic "everything planned
  // gets paid" projection above. Only the real current month (and any
  // future one) is judged by what's actually been ticked paid — a month
  // that's already in the past is treated as fully settled, same as
  // Planned, since by now those bills have obviously gone out. Without
  // this, every already-closed month (where nothing was ever marked paid
  // because the feature didn't exist yet, or you simply never went back
  // to tick old months) would look like untouched income and that
  // phantom surplus would compound forward indefinitely.
  const realCurrentMonthKey = currentMonth().slice(0, 7);
  const paidLeftoverByMonth = new Map(
    monthSummaries.map((s) => {
      const key = s.month.slice(0, 7);
      return [key, key < realCurrentMonthKey ? s.leftover : s.paidLeftover];
    })
  );
  paidLeftoverByMonth.set(monthKey, monthKey < realCurrentMonthKey ? monthlyLeftover : monthlyPaidLeftover);
  const netByPeriod = selectedAccountId
    ? accountNetByPeriod(accountTransactions, selectedAccountId)
    : new Map<string, PeriodNet>();
  const activityMonthKeys = [
    ...plannedLeftoverByMonth.keys(),
    ...Array.from(netByPeriod.keys()).map((k) => k.slice(0, 7)),
  ].sort();
  const minMonthKey = activityMonthKeys[0] ?? monthKey;

  const periodChain = buildPeriodChain(plannedLeftoverByMonth, netByPeriod, minMonthKey, monthKey);
  const plannedMonthPeriods = periodChain.filter((p) => p.monthKey === monthKey);
  const carryIn = plannedMonthPeriods[0].monthCarryIn;
  const leftForMonth = plannedMonthPeriods[2].remaining;

  // The spending budget only counts your own money:
  // - the part of an expense someone else owes you (People Owe Me) never
  //   counts as your spending, and the income logged when they pay you
  //   back never counts as income — lending money and getting it back
  //   doesn't change what you have to spend, only your bank balance;
  // - every still-pending transaction (minus anyone else's share of it) is
  //   taken off the viewed month up front, since that money's already
  //   committed. As it clears it moves into its period's logged spend
  //   instead, so it's never counted twice.
  // Each 10-day period gets a third of the month, and the month-end
  // remaining is "After Pending Clears".
  const budgetTransactions = accountTransactions
    .filter((tx) => !repaymentTxIds.has(tx.id))
    .map((tx) => {
      const othersShare = othersShareByTx.get(tx.id);
      return othersShare ? { ...tx, amount: Math.max(0, tx.amount - othersShare) } : tx;
    });
  const budgetNetByPeriod = selectedAccountId
    ? accountNetByPeriod(budgetTransactions, selectedAccountId)
    : new Map<string, PeriodNet>();
  const budgetPendingNet = selectedAccountId ? computePendingAccountNet(budgetTransactions, selectedAccountId) : 0;
  const budgetLeftoverByMonth = new Map(plannedLeftoverByMonth);
  budgetLeftoverByMonth.set(monthKey, (budgetLeftoverByMonth.get(monthKey) ?? 0) + budgetPendingNet);
  const monthPeriods = buildPeriodChain(budgetLeftoverByMonth, budgetNetByPeriod, minMonthKey, monthKey).filter(
    (p) => p.monthKey === monthKey
  );
  const leftAfterPending = monthPeriods[2].remaining;

  const paidPeriodChain = buildPeriodChain(paidLeftoverByMonth, netByPeriod, minMonthKey, monthKey);
  const paidMonthPeriods = paidPeriodChain.filter((p) => p.monthKey === monthKey);
  const actualLeftForMonth = paidMonthPeriods[2].remaining;

  const isCurrentMonth = month === currentMonth();
  const todayDay = Number(todayStr().slice(8, 10));
  const currentPeriodIndex = todayDay <= 10 ? 0 : todayDay <= 20 ? 1 : 2;
  const periodLabels = ["1–10", "11–20", `21–${monthEnd.slice(8, 10)}`];

  // Turns each 10-day period's leftover into a per-day number. The active
  // period (when viewing the current month) divides what's actually left
  // by the days remaining — including today — so it adapts as you under-
  // or over-spend; every other period just shows its flat base/10 average
  // as a reference, since there's no "today" to anchor a live number to.
  const periodStartDays = [1, 11, 21] as const;
  const periodEndDays = [10, 20, Number(monthEnd.slice(8, 10))] as const;
  function daysLeftInPeriod(i: number): number {
    if (!isCurrentMonth) return periodEndDays[i] - periodStartDays[i] + 1;
    if (i < currentPeriodIndex) return 0;
    if (i > currentPeriodIndex) return periodEndDays[i] - periodStartDays[i] + 1;
    return periodEndDays[i] - todayDay + 1;
  }
  // Daily Spend Limit ("fixed daily"): what was left in the current 10-day
  // period at the START of today, spread over its remaining days including
  // today. Today's own spending doesn't move today's limit — it shows up in
  // "Left today" instead, and rolls into tomorrow's recalculated limit.
  // "Today" is the Dubai calendar date. If that date has already crossed into
  // the next period while the rest of the page is still on the server's date
  // (00:00–04:00 Dubai on the 1st/11th/21st), fall back to the server's date.
  const dubaiToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const dubaiDay = Number(dubaiToday.slice(8, 10));
  const dubaiPeriodIndex = dubaiDay <= 10 ? 0 : dubaiDay <= 20 ? 1 : 2;
  const useDubaiDay = dubaiToday.slice(0, 7) === monthKey && dubaiPeriodIndex === currentPeriodIndex;
  const limitDate = useDubaiDay ? dubaiToday : todayStr();
  const limitDay = useDubaiDay ? dubaiDay : todayDay;
  const activeDaysLeft = isCurrentMonth ? periodEndDays[currentPeriodIndex] - limitDay + 1 : 0;
  // Today's net effect on the period figure: the same per-transaction amounts
  // the period chain uses (budgetTransactions — receivable shares removed,
  // repayments excluded — cleared deltas only). Negative = net spend.
  const todayNet = selectedAccountId
    ? budgetTransactions
        .filter((tx) => tx.date === limitDate)
        .reduce((sum, tx) => sum + transactionAccountDelta(tx, selectedAccountId), 0)
    : 0;
  const leftAtStartOfToday = monthPeriods[currentPeriodIndex].remaining - todayNet;
  const dailySpendLimit = isCurrentMonth && activeDaysLeft > 0 ? leftAtStartOfToday / activeDaysLeft : null;
  const leftToday = dailySpendLimit !== null ? dailySpendLimit + todayNet : null;

  const spentByDate = new Map<string, number>();
  for (const tx of accountDiaryTransactions) {
    if (tx.type !== "expense") continue;
    spentByDate.set(tx.date, (spentByDate.get(tx.date) ?? 0) + tx.amount);
  }

  const byDate = new Map<string, typeof accountDiaryTransactions>();
  for (const tx of accountDiaryTransactions) {
    const list = byDate.get(tx.date);
    if (list) list.push(tx);
    else byDate.set(tx.date, [tx]);
  }
  const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));

  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const editPlannedExpensesHref = `/expenses?month=${monthInputValue}${
    selectedAccountId ? `&account=${selectedAccountId}` : ""
  }`;

  return (
    <div className="pb-10">
      <PageHeader
        title="Day-to-Day Expenses"
        right={
          <Link
            href={`/day-to-day/new?month=${monthInputValue}${
              selectedAccountId ? `&account=${selectedAccountId}` : ""
            }`}
            className="flex items-center gap-1 rounded-full bg-[var(--color-post)] text-black text-sm font-semibold px-4 py-1.5 active:scale-95 transition-transform"
          >
            <span className="text-base leading-none">+</span> Add
          </Link>
        }
      />
      <div className="flex justify-center mb-4">
        <FinanceSectionTabs active="day-to-day" />
      </div>

      <main className="mx-auto max-w-2xl px-4 sm:px-6">
        <AmountVisibilityProvider>
        <div className="flex items-center justify-center gap-2 mb-4">
          <Link
            href={`/day-to-day?month=${monthToInputValue(prev)}${
              selectedAccountId ? `&account=${selectedAccountId}` : ""
            }`}
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-white/5 transition-colors"
            aria-label="Previous month"
          >
            ←
          </Link>
          <span className="font-display text-2xl min-w-[12ch] text-center">
            {formatMonth(month)}
          </span>
          <Link
            href={`/day-to-day?month=${monthToInputValue(next)}${
              selectedAccountId ? `&account=${selectedAccountId}` : ""
            }`}
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-white/5 transition-colors"
            aria-label="Next month"
          >
            →
          </Link>
        </div>

        <div className="flex justify-center gap-4 mb-4">
          <Link
            href={`/day-to-day/accounts?month=${monthInputValue}${
              selectedAccountId ? `&account=${selectedAccountId}` : ""
            }`}
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-white/5 transition-colors"
          >
            Accounts
          </Link>
          <Link
            href={`/day-to-day/categories?month=${monthInputValue}${
              selectedAccountId ? `&account=${selectedAccountId}` : ""
            }`}
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-white/5 transition-colors"
          >
            Categories
          </Link>
          <Link
            href={`/day-to-day/stats${selectedAccountId ? `?account=${selectedAccountId}` : ""}`}
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-white/5 transition-colors"
          >
            Stats
          </Link>
          <Link
            href="/day-to-day/people"
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-white/5 transition-colors"
          >
            People Owe Me
          </Link>
        </div>

        <div className="flex justify-center mb-3">
          <AccountQuickTabs
            accounts={accounts}
            selectedAccountId={selectedAccountId}
            basePath="/day-to-day"
            extraQuery={`month=${monthInputValue}`}
          />
        </div>

        {selectedAccount && (
          <div className="flex justify-end mb-3">
            <VisibilityMasterToggle />
          </div>
        )}

        {selectedAccount && (
          <div className="grid grid-cols-2 gap-3 mb-6 sm:grid-cols-4">
            <StatCard
              color={CARD_RED}
              title="Left After Bills"
              maskId="planned-balance"
              value={leftForMonth}
              currency={selectedAccount.currency}
              caption="Once every planned expense is paid"
              owed={totalOutstandingOwed}
              owedMaskId="planned-personal"
            />
            <StatCard
              color={CARD_BLUE}
              title="Bank Balance"
              maskId="actual-balance"
              value={actualLeftForMonth}
              currency={selectedAccount.currency}
              caption="What your account shows right now"
              owed={totalOutstandingOwed}
              owedMaskId="actual-personal"
            />
            <StatCard
              color={CARD_WHITE}
              title="After Pending Clears"
              maskId="balance-after-pending"
              value={leftAfterPending}
              currency={selectedAccount.currency}
              caption={[
                budgetPendingNet !== 0
                  ? `Your own money once ${formatSignedMoney(budgetPendingNet, selectedAccount.currency)} of pending spends go through`
                  : "Your own money, no pending spends",
                totalOutstandingOwed > 0
                  ? `money you've lent (${formatMoney(totalOutstandingOwed, selectedAccount.currency)}) doesn't count against it`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              owed={0}
              owedMaskId="after-pending-personal"
            />
            <StatCard
              color={CARD_WHITE}
              title="Daily Spend Limit"
              maskId="month-daily-budget"
              value={dailySpendLimit}
              currency={selectedAccount.currency}
              caption={
                dailySpendLimit !== null
                  ? `${formatMoney(monthPeriods[currentPeriodIndex].remaining, selectedAccount.currency)} left in days ${periodLabels[currentPeriodIndex]}, over ${activeDaysLeft} day${activeDaysLeft === 1 ? "" : "s"}`
                  : "Only shown for the current month"
              }
              owed={0}
              owedMaskId="month-daily-personal"
              owedSuffix="/day"
            >
              {dailySpendLimit !== null && leftToday !== null && (
                <div className="text-sm mt-2 pt-2 border-t border-white/10 space-y-0.5">
                  <p>
                    <span className="text-[var(--color-fg-dim)]">Today&apos;s limit </span>
                    <MaskedAmount id="month-daily-today-limit">
                      {formatMoney(dailySpendLimit, selectedAccount.currency)}
                    </MaskedAmount>
                  </p>
                  <p>
                    <span className="text-[var(--color-fg-dim)]">Left today </span>
                    <span style={{ color: leftToday < 0 ? "var(--color-negative)" : undefined }}>
                      <MaskedAmount id="month-daily-left-today">
                        {formatMoney(leftToday, selectedAccount.currency)}
                      </MaskedAmount>
                    </span>
                  </p>
                </div>
              )}
            </StatCard>
            <div className="col-span-2 sm:col-span-4 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] p-4 text-center">
              <p className="text-xs mb-1" style={{ color: "var(--color-accent)" }}>
                Total Expenses
              </p>
              <p className="font-display text-3xl">
                <MaskedAmount id="total-expenses">
                  {formatMoney(totalExpensesForMonth, selectedAccount.currency)}
                </MaskedAmount>
              </p>
              <p className="text-xs text-[var(--color-fg-dim)] mt-1">
                Logged in the diary this month
              </p>
            </div>
          </div>
        )}

        <details className="mb-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
              Planned Expenses Breakdown
            </span>
            <span className="text-xs text-[var(--color-fg-dim)]">▾</span>
          </summary>
          <div className="grid grid-cols-2 gap-3 px-4 pb-4">
            <div className="rounded-xl bg-white/5 p-4">
              <p className="text-xs mb-1" style={{ color: "var(--color-accent)" }}>
                From Planned Expenses
              </p>
              <p className="font-display text-xl">
                <MaskedAmount id="breakdown-planned">
                  {formatMoney(monthlyLeftover, selectedAccount?.currency)}
                </MaskedAmount>
              </p>
            </div>
            <div className="rounded-xl bg-white/5 p-4">
              <p className="text-xs mb-1" style={{ color: "var(--color-accent)" }}>
                Carried over
              </p>
              <p
                className="font-display text-xl"
                style={{ color: carryIn < 0 ? "var(--color-negative)" : carryIn > 0 ? "var(--color-positive)" : undefined }}
              >
                <MaskedAmount id="breakdown-carried">
                  {formatSignedMoney(carryIn, selectedAccount?.currency)}
                </MaskedAmount>
              </p>
            </div>
          </div>
        </details>

        <details className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
              10-Day Periods
            </span>
            <span className="text-xs text-[var(--color-fg-dim)]">▾</span>
          </summary>
          <div className="flex flex-col gap-2 px-4 pb-4">
            {monthPeriods.map((p, i) => {
              const active = isCurrentMonth && i === currentPeriodIndex;
              const left = daysLeftInPeriod(i);
              const dailyForPeriod = active && left > 0 ? p.remaining / left : p.base / 10;
              return (
                <div
                  key={p.key}
                  className="rounded-xl bg-white/5 p-4"
                  style={{
                    border: `1px solid ${active ? "var(--color-accent)" : "var(--color-border)"}`,
                  }}
                >
                  <div className="flex items-center justify-between mb-1 gap-2">
                    <p className="text-xs" style={{ color: "var(--color-accent)" }}>
                      Days {periodLabels[i]}
                      {active ? " · current" : ""}
                    </p>
                    <p className="text-xs text-[var(--color-fg-dim)] text-right">
                      {formatMoney(p.base, selectedAccount?.currency)} base
                      {p.carryIn !== 0
                        ? ` ${p.carryIn > 0 ? "+" : "-"} ${formatMoney(Math.abs(p.carryIn), selectedAccount?.currency)} carried`
                        : ""}
                    </p>
                  </div>
                  <p
                    className="font-display text-2xl"
                    style={{
                      color: p.remaining < 0 ? "var(--color-negative)" : "var(--color-positive)",
                    }}
                  >
                    <MaskedAmount id={`period-${p.key}`}>
                      {formatMoney(p.remaining, selectedAccount?.currency)} left
                    </MaskedAmount>
                  </p>
                  <p className="text-xs text-[var(--color-fg-dim)] mt-0.5">
                    {active && left > 0
                      ? `${formatMoney(dailyForPeriod, selectedAccount?.currency)}/day for the next ${left} day${left === 1 ? "" : "s"}`
                      : `${formatMoney(dailyForPeriod, selectedAccount?.currency)}/day flat average`}
                  </p>
                  {(p.expense > 0 || p.income > 0) && (
                    <p className="text-sm text-white/80 mt-1">
                      Spent {formatMoney(p.expense, selectedAccount?.currency)}
                      {p.income > 0 ? `, +${formatMoney(p.income, selectedAccount?.currency)} income` : ""}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </details>

        {selectedAccount && (
          <details className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
                Calendar — {formatMonth(month)}
              </span>
              <span className="text-xs text-[var(--color-fg-dim)]">▾</span>
            </summary>
            <div className="px-4 pb-4">
              <SpendingCalendar
                monthStart={monthStart}
                monthEnd={monthEnd}
                spentByDate={spentByDate}
                today={todayStr()}
                currency={selectedAccount.currency}
              />
            </div>
          </details>
        )}

        <details className="mb-6 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-4 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
              Expenses{selectedAccount ? ` — ${selectedAccount.name}` : ""}
            </span>
            <span className="text-xs text-[var(--color-fg-dim)]">▾</span>
          </summary>
          <div className="px-4 pb-4">
            <div className="flex flex-col gap-4">
              {dates.map((date) => (
                <div key={date}>
                  <p className="text-xs font-medium text-[var(--color-fg-dim)] mb-1.5">{date}</p>
                  <div className="flex flex-col gap-2">
                    {byDate.get(date)!.map((tx) => (
                      <DiaryEntryCard
                        key={tx.id}
                        tx={tx}
                        accountsById={accountsById}
                        categoriesById={categoriesById}
                        perspectiveAccountId={selectedAccountId ?? undefined}
                        month={monthInputValue}
                        outstandingOwed={outstandingByTx.get(tx.id) ?? 0}
                      />
                    ))}
                  </div>
                </div>
              ))}
              {dates.length === 0 && (
                <p className="text-sm text-[var(--color-fg-dim)] py-6 text-center">
                  No transactions logged this month yet.
                </p>
              )}
            </div>

            {selectedAccount && expensePieData.length > 0 && (
              <section className="mt-6">
                <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-accent)" }}>
                  {selectedAccount.name}: spending by category
                </h2>
                <CategoryPieChart data={expensePieData} currency={selectedAccount.currency} />
              </section>
            )}

            {selectedAccount && incomePieData.length > 0 && (
              <section className="mt-6">
                <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-accent)" }}>
                  {selectedAccount.name}: income by category
                </h2>
                <CategoryPieChart data={incomePieData} currency={selectedAccount.currency} />
              </section>
            )}
          </div>
        </details>

        <div className="border-t border-[var(--color-border)] mb-6" />

        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
              Planned Expenses{selectedAccount ? ` — ${selectedAccount.name}` : ""}
            </h2>
            <Link
              href={editPlannedExpensesHref}
              className="text-xs text-[var(--color-fg-dim)] hover:text-white/80 transition-colors"
            >
              Edit in Planned Expenses →
            </Link>
          </div>
          <div className="flex flex-col gap-2">
            {plannedExpenses.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--color-border)] px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {entry.name}
                    {entry.paid && (
                      <span
                        className="ml-2 text-xs align-middle"
                        style={{ color: "var(--color-positive)" }}
                      >
                        ✓ paid
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[var(--color-fg-dim)] truncate">
                    {entry.date_label} · {CATEGORY_LABELS[entry.category]}
                  </p>
                </div>
                <span
                  className="text-sm font-semibold tabular-nums shrink-0"
                  style={{ color: "var(--color-negative)" }}
                >
                  <MaskedAmount id={`planned-entry-${entry.id}`}>
                    -{formatMoney(entry.amount, selectedAccount?.currency)}
                  </MaskedAmount>
                </span>
              </div>
            ))}
            {plannedExpenses.length === 0 && (
              <p className="text-sm text-[var(--color-fg-dim)] py-4 text-center">
                No planned expenses set for this account this month.
              </p>
            )}
          </div>
        </section>
        </AmountVisibilityProvider>
      </main>
    </div>
  );
}

const CARD_RED = "#ff6b6b";
const CARD_BLUE = "#4ad9ff";
const CARD_WHITE = "#f4f6fb";

/** One tinted balance card on the Day-to-Day header — title and border in the card's own colour, with an optional "personal" line adding what people owe you. */
function StatCard({
  color,
  title,
  maskId,
  value,
  currency,
  caption,
  owed,
  owedMaskId,
  owedSuffix = "",
  children,
}: {
  color: string;
  title: string;
  maskId: string;
  value: number | null;
  currency: Currency;
  caption: string;
  owed: number;
  owedMaskId: string;
  owedSuffix?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="rounded-xl bg-[var(--color-surface)] p-4 text-center"
      style={{ border: `1px solid ${color}`, boxShadow: `inset 0 0 0 1px ${color}33` }}
    >
      <p className="text-xs mb-1 font-semibold" style={{ color }}>
        {title}
      </p>
      <p
        className="font-display text-3xl"
        style={{ color: value !== null && value < 0 ? "var(--color-negative)" : undefined }}
      >
        <MaskedAmount id={maskId}>
          {value !== null ? `${formatMoney(value, currency)}${owedSuffix}` : "—"}
        </MaskedAmount>
      </p>
      <p className="text-xs text-[var(--color-fg-dim)] mt-1">{caption}</p>
      {value !== null && owed > 0 && (
        <p className="text-sm mt-2 pt-2 border-t border-white/10" style={{ color: "var(--color-positive)" }}>
          <MaskedAmount id={owedMaskId}>
            {formatMoney(value + owed, currency)}
            {owedSuffix} personal
          </MaskedAmount>
          <span className="block text-xs text-[var(--color-fg-dim)] mt-0.5">
            incl. {formatMoney(owed, currency)}
            {owedSuffix} owed to you
          </span>
        </p>
      )}
      {children}
    </div>
  );
}
