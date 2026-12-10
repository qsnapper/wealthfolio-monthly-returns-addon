import type { Account } from "@wealthfolio/addon-sdk";
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Icons,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  cn,
  useIsMobile,
} from "@wealthfolio/ui";
import { useState, type ComponentProps } from "react";
import { PORTFOLIO_ID } from "../hooks/use-data";

/**
 * The account picker in the page header, built like Wealthfolio's own on the
 * Holdings and Insights pages (its AccountScopeSelector): a pill that opens a
 * searchable list, with a sheet on phones. One account at a time.
 *
 * Wealthfolio's picker also lists Portfolios; add-ons can't list them yet.
 * See "Waiting on Wealthfolio" in AGENTS.md.
 */

type Icon = (typeof Icons)[keyof typeof Icons];

const ALL_ACCOUNTS = "All Accounts";
const TITLE = "Select account scope";

/** Each account type's icon, as in Wealthfolio; anything else gets the wallet. */
const ACCOUNT_TYPE_ICONS: Record<string, Icon> = {
  SECURITIES: Icons.Briefcase,
  CASH: Icons.DollarSign,
  CREDIT_CARD: Icons.CreditCard,
  CRYPTOCURRENCY: Icons.Bitcoin,
};

interface AccountPickerProps {
  /** PORTFOLIO_ID for all accounts, otherwise an account id. */
  value: string;
  onChange: (value: string) => void;
  accounts: Account[];
}

export function AccountPicker({ value, onChange, accounts }: AccountPickerProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const isAll = value === PORTFOLIO_ID;
  // "Account" while the list loads, as in Wealthfolio.
  const label = isAll ? ALL_ACCOUNTS : (accounts.find((a) => a.id === value)?.name ?? "Account");

  const select = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  const trigger = (
    <Trigger isAll={isAll} label={label} open={open} isMobile={isMobile} aria-label={`${TITLE}: ${label}`} />
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={trigger} />
        <SheetContent side="bottom" className="mx-1 h-[80vh] rounded-t-4xl p-0">
          <SheetHeader className="border-border border-b px-6 py-4">
            <SheetTitle>{TITLE}</SheetTitle>
          </SheetHeader>
          <AccountList
            value={value}
            accounts={accounts}
            onSelect={select}
            commandClassName="h-[calc(80vh-4.5rem)] rounded-none"
            listClassName="min-h-0 max-h-none flex-1 px-2 py-2"
            itemClassName={cn(
              "min-h-12 gap-3 rounded-xl px-3 py-2 text-base",
              "[&_[data-slot=icon-tile]]:size-8 [&_[data-slot=icon-tile]]:rounded-lg [&_[data-slot=icon-tile]_svg]:size-4",
              "[&_[data-slot=account-meta]]:text-sm",
            )}
          />
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent className="w-80 p-0" align="end" sideOffset={8}>
        <AccountList value={value} accounts={accounts} onSelect={select} itemClassName="gap-2.5 px-3 py-2" />
      </PopoverContent>
    </Popover>
  );
}

type TriggerProps = Omit<ComponentProps<typeof Button>, "variant"> & {
  isAll: boolean;
  label: string;
  open: boolean;
  isMobile: boolean;
};

/** A pill with the selection's name; on phones, a filter icon with a dot when narrowed. */
function Trigger({ isAll, label, open, isMobile, className, ...props }: TriggerProps) {
  return (
    <Button
      variant={isMobile ? "secondary" : "outline"}
      role="combobox"
      aria-expanded={open}
      size={isMobile ? "icon-xs" : "default"}
      className={cn(
        "flex items-center gap-2 font-medium",
        isMobile
          ? "overflow-visible! rounded-full max-lg:my-1 max-lg:after:-inset-y-1 pointer-coarse:my-1 pointer-coarse:after:-inset-y-1"
          : "bg-secondary/30 hover:bg-muted/80 min-w-55 h-10 justify-between rounded-full border-none px-4 text-sm",
        className,
      )}
      {...props}
    >
      {isMobile ? (
        <>
          <span className="relative" aria-hidden="true">
            <Icons.ListFilter className="h-4 w-4" />
            {!isAll && <span className="bg-primary absolute -start-[1.5px] -top-1 h-2 w-2 rounded-full" />}
          </span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        <>
          {isAll ? (
            <Icons.Wallet className="h-4 w-4 shrink-0 opacity-70" />
          ) : (
            <Icons.CreditCard className="h-4 w-4 shrink-0 opacity-70" />
          )}
          <span className="min-w-0 flex-1 truncate text-start">{label}</span>
          <Icons.ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </>
      )}
    </Button>
  );
}

function AccountList({
  value,
  accounts,
  onSelect,
  commandClassName,
  listClassName,
  itemClassName,
}: {
  value: string;
  accounts: Account[];
  onSelect: (value: string) => void;
  commandClassName?: string;
  listClassName?: string;
  itemClassName?: string;
}) {
  return (
    <Command className={commandClassName}>
      <CommandInput placeholder="Search accounts..." />
      <CommandList className={listClassName}>
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup>
          <CommandItem className={itemClassName} onSelect={() => onSelect(PORTFOLIO_ID)}>
            <IconTile icon={Icons.Wallet} />
            <span className="min-w-0 flex-1 truncate">{ALL_ACCOUNTS}</span>
            <Checkmark shown={value === PORTFOLIO_ID} />
          </CommandItem>
        </CommandGroup>
        {accounts.length > 0 && (
          <CommandGroup heading="Accounts">
            {accounts.map((a) => (
              <CommandItem
                key={a.id}
                value={a.id}
                keywords={[a.name, a.currency]}
                className={itemClassName}
                onSelect={() => onSelect(a.id)}
              >
                <IconTile icon={ACCOUNT_TYPE_ICONS[a.accountType] ?? Icons.Wallet} />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span data-slot="account-meta" className="text-muted-foreground shrink-0 text-xs">
                  {a.currency}
                </span>
                <Checkmark shown={value === a.id} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/** An icon on a muted tile, as in Wealthfolio's pickers. */
function IconTile({ icon: TileIcon }: { icon: Icon }) {
  return (
    <span
      data-slot="icon-tile"
      className="bg-muted text-muted-foreground flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
      aria-hidden="true"
    >
      <TileIcon className="h-3.5 w-3.5" />
    </span>
  );
}

function Checkmark({ shown }: { shown: boolean }) {
  return <Icons.Check className={cn("ms-auto h-4 w-4", shown ? "opacity-100" : "opacity-0")} />;
}
