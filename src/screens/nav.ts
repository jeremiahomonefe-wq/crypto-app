// Every place the app can go. Tabs live in the bar; pages open over the content with a back arrow.
export type Tab = 'home' | 'wallet' | 'assets' | 'history' | 'profile';
export type Page = 'deposit' | 'buy' | 'withdraw' | 'notifications' | 'statement' | 'accounts' | 'converter' | 'insights' | 'alerts' | 'rewards' | 'learn' | 'support'
  | 'setup' | 'edit-profile' | 'account-settings' | 'crypto-settings' | 'security' | 'preferences' | 'suggestions' | 'others';
export type Dest = Tab | Page | 'sell';
export const isTab = (d: string): d is Tab => ['home', 'wallet', 'assets', 'history', 'profile'].includes(d);
export type HistoryFilter = { types?: string[]; status?: string; from?: string; to?: string };
export type Open = (d: Dest, opts?: { txId?: number; filter?: HistoryFilter }) => void;
