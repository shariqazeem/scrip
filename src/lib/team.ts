/**
 * THE TEAM'S OWN WALLETS — declared, so every count of people can leave them out.
 *
 * A receipt to one of these is Scrip paying itself or its founder testing the product. A judge
 * reading the ledger should not have to work that out from addresses, and a number that
 * counts people should never quietly include the people who built it. Surfaces that show a
 * receipt mark these; surfaces that count people count the others. None of them hides one.
 */
export const TEAM: ReadonlyMap<string, string> = new Map([
  ["BbDN31Q4qK53ddNuJnvpvWfC5UFMi87HGxQmuJobUv3q", "@scrip — Scrip's own register"],
  ["EsWeMEvuLDV2Q4CXigZbETzqXfEQwZntQjwD4Cy8AgY5", "@shariq — the founder"],
  ["9zzN2FkbG2AwHZCH1cnH6Wxo4V7YzFoKKqJXRvLATohJ", "Scrip's saving service"],
  ["E73zEBRtVvRKQNGmU5ABEgsq4ufQ8WhsC6vktTEqoJ8s", "Scrip's saving service, second server"],
  ["CGRv3QJTLbcYKCN9R4hNqN1pt5vEBqWY9MLNxSKu13aA", "Scrip's service wallet"],
  // Claimed from the founder's gifts while the claim flow was being tested, 22–23 September.
  // Counted as the team's until shown otherwise: a count of outsiders should err low.
  ["5hqYeJRgY8oSoYGTBaxqggpJroEhKHvSNgbrYCjuqDaj", "a claim made while testing"],
  ["8VLpA2ABxTC1dSnfFHoguASWCwDbX2PD7nsm9nYJPazW", "a claim made while testing"],
  // The founder's demo wallet: the rule turned on and the first $5 swept on camera, 24 September.
  ["6mCBiCNNpaN8roM3HDJazNtceKEkTbWQzep71ae9fKDE", "the demo wallet"],
  // The founder's fresh Phantom account: the first start through the one-card flow, 9 October.
  ["4hf34x32RzZ5FS3JUXoZ5eFZCZtdZDnNq1QjAxXRS3dV", "the founder's test wallet"],
  ["9P3hWtaU6k2jxm3w1YMdEB9d8yEApQDZdEoQ9u3F2TSo", "the founder's test wallet, the first start that saved its last payment"],
  // The founder's fresh Phantom account for the submitted demo, recorded 13 October at 03:53
  // Lahore. Left off this list, it was counted as "1 person outside the team is saving".
  ["B4AwMqvSUcK4Lds1L9FKqpNJH63i82L6PRLkwimcB7FG", "the founder's demo wallet, 13 October"],
]);

/**
 * PAID TESTERS — people paid to try Scrip and say what broke. Not the team, and not strangers:
 * their stubs say "paid tester" and every count of people outside the team leaves them out, so a
 * paid test is never passed off as a user. Add each with the date and what they were paid.
 */
export const TESTERS: ReadonlyMap<string, string> = new Map<string, string>([
  // ["<address>", "paid tester, 9 Oct 2026, $10 USDC"],
]);

/**
 * Scrip's saving service among the team's wallets: they sign saves, matches and fee claims, which move
 * a saver's own money or a launch's fees, never Scrip's. Read from TEAM, so there is one list.
 */
export const SAVING_SERVICE: ReadonlySet<string> = new Set([...TEAM].filter(([, label]) => label.startsWith("Scrip's saving service")).map(([address]) => address));

export function isTeam(address: string | null | undefined): boolean {
  return typeof address === "string" && TEAM.has(address);
}

export function isTester(address: string | null | undefined): boolean {
  return typeof address === "string" && TESTERS.has(address);
}

/** Neither the team nor a paid tester: someone Scrip actually reached. */
export function isStranger(address: string | null | undefined): boolean {
  return typeof address === "string" && !TEAM.has(address) && !TESTERS.has(address);
}

/** The word a stub wears beside the brand for a wallet that is not a stranger's, or nothing. */
export function walletTag(address: string | null | undefined): "team" | "paid tester" | undefined {
  return isTeam(address) ? "team" : isTester(address) ? "paid tester" : undefined;
}

/** What the count of receipts reads of each: who received it, its kind, and who paid (empty for a save). */
export type ReceiptMoney = { readonly recipient: string; readonly kind: string; readonly payer: string };

/** Whose dollars a receipt moved: the saver's own for an automatic save, the payer's for a payment. */
export function moneyOf(r: ReceiptMoney): string {
  return r.kind === "sweep" || r.payer === "" ? r.recipient : r.payer;
}

/**
 * Paid with Scrip's money: from one of its wallets, or by someone Scrip paid to test (anyone Scrip
 * pays counts as team). Such a receipt is never counted as a person outside the team saving.
 */
export function paidByScrip(r: ReceiptMoney): boolean {
  return !isStranger(moneyOf(r));
}

/**
 * Receipts to people outside the team, paid with money that wasn't Scrip's, and apart from them the
 * receipts Scrip paid to such people and the paid testers' own.
 */
export function outsideTeam(rows: ReadonlyArray<ReceiptMoney>): {
  readonly receipts: number;
  readonly wallets: number;
  readonly scripReceipts: number;
  readonly scripWallets: number;
  readonly testerReceipts: number;
  readonly testers: number;
} {
  const reached = rows.filter((r) => isStranger(r.recipient));
  const outside = reached.filter((r) => !paidByScrip(r));
  const scrip = reached.filter((r) => paidByScrip(r));
  const testers = rows.filter((r) => isTester(r.recipient));
  return {
    receipts: outside.length,
    wallets: new Set(outside.map((r) => r.recipient)).size,
    scripReceipts: scrip.length,
    scripWallets: new Set(scrip.map((r) => r.recipient)).size,
    testerReceipts: testers.length,
    testers: new Set(testers.map((r) => r.recipient)).size,
  };
}
