# Changelog

All notable changes to Monthly Returns are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.4] - 2026-12-10

### Fixed

- A month that ends on prices Wealthfolio hadn't updated for over a week, or
  starts from one, now shows "–" for its return, gain and change instead of
  0 one month and the whole move in a later one. Hovering the month gives the
  date of the prices. This happens with funds priced by hand, for example
  only on purchase dates.

### Changed

- The author is shown as Quintus Snapper.

## [1.1.3] - 2026-12-10

### Changed

- The account picker looks and works like the one on Wealthfolio's Holdings
  and Insights pages: a rounded button that opens a searchable list, with
  each account's type icon and currency, and a sheet on phones. Closed
  accounts that aren't archived are listed too, as they are there.

## [1.1.2] - 2026-12-10

### Fixed

- A deposit or withdrawal on a day Wealthfolio couldn't value no longer shows
  as a loss in one month and a gain in the next. The gain now counts it in the
  month whose value first includes it, and the month's tooltip says so. The
  Deposits view still shows it in the month it was made.
- Value that appears after a day Wealthfolio couldn't value, with no recorded
  deposit, is no longer counted as gain.
- A deposit of unknown size in a month with no valued days now leaves the next
  month's gain unknown instead of counting it as gain.
- The tooltip shows "–" for net deposits when a deposit's size is unknown,
  matching the Deposits view.
- No month is highlighted as best or worst when every month is the same, such
  as a cash account at 0.0 %.
- The note under the Returns table only shows when the table has a "–" to
  explain.
- The Value view's description no longer says "green" and "red", which was
  wrong for other gain and loss colour settings.
- Short amounts keep the minus in front of the currency symbol on
  right-to-left pages and in regions with their own minus sign, and follow
  the formatting region set for the currency.
- Secondary text in the tooltips is easier to read.
- The page refreshes its data each time it opens, so changes made in
  Wealthfolio (new activities, Recalculate History) show up straight away.
- A saved account that has since been deleted no longer sends a failing
  request before the page falls back to "All accounts".
- Picking an account right as the page opens can no longer be undone by the
  saved choice loading late.
- The README names the sidebar entry correctly: **Monthly Returns**.

## [1.1.1] - 2026-11-07

### Fixed

- Month columns now share the table width equally, so they line up from
  table to table instead of following their widest value.

### Added

- A screenshot in the README.

## [1.1.0] - 2026-11-07

### Added

- **Deposits** view in the value table: net deposits for each month (money
  moved in minus money moved out) and for the full year. Shown in a neutral
  colour, because a deposit isn't a gain and a withdrawal isn't a loss. A month
  where Wealthfolio doesn't know a deposit's size shows "–".

## [1.0.0] - 2026-11-07

### Added

- First public release.
- **Monthly returns** table: the time-weighted return of each month, or the
  gain or loss in money, with the best and worst months highlighted.
- **Portfolio value by month** table: the value at each month end, or the
  change from the month before.
- Month details on hover: start and end value, net deposits, gain or loss and
  return.
- Returns are worked out the way Wealthfolio's own performance page does. Days
  it can't vouch for (holdings it couldn't value, a deposit of unknown size)
  are left out rather than guessed; the month shows "–" and says why.
- "All accounts" or a single account. Your account and view choices are
  remembered between visits.
- Follows Wealthfolio's privacy mode, number format and gain/loss colours.

[1.1.4]: https://github.com/qsnapper/wealthfolio-monthly-returns-addon/releases/tag/v1.1.4
[1.1.3]: https://github.com/qsnapper/wealthfolio-monthly-returns-addon/releases/tag/v1.1.3
[1.1.2]: https://github.com/qsnapper/wealthfolio-monthly-returns-addon/releases/tag/v1.1.2
[1.1.1]: https://github.com/qsnapper/wealthfolio-monthly-returns-addon/releases/tag/v1.1.1
[1.1.0]: https://github.com/qsnapper/wealthfolio-monthly-returns-addon/releases/tag/v1.1.0
[1.0.0]: https://github.com/qsnapper/wealthfolio-monthly-returns-addon/releases/tag/v1.0.0
