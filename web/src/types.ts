export type ItemType = 'login' | 'device' | 'wifi' | 'phone' | 'note' | 'card';

export const ITEM_TYPES: ItemType[] = ['login', 'device', 'wifi', 'phone', 'note', 'card'];

export interface CustomField {
  name: string;
  value: string;
  hidden: boolean;
}

export interface PasswordHistoryEntry {
  password: string;
  /** Phone locks: the unlock pattern that went with it. */
  pattern?: string;
  changedAt: number;
}

/** Everything inside an item is encrypted before it leaves the device. */
export interface ItemData {
  type: ItemType;
  title: string;
  /**
   * Location / client / description. This is what tells apart two entries that share
   * the same address and username (e.g. ten routers at 192.168.1.1 all using "admin").
   */
  label?: string;
  username?: string;
  password?: string;
  urls?: string[];
  /**
   * Other places this entry fills in, added by "remember for this app" on Android
   * (androidapp://package or https://site). Website logins keep these in `urls` instead.
   */
  autofillLinks?: string[];
  // network device
  host?: string;
  port?: string;
  protocol?: string;
  model?: string;
  mac?: string;
  // wi-fi
  ssid?: string;
  security?: string;
  // phone lock (its PIN or password is in `password`)
  /** Android unlock pattern: dots 1-9 from the top left, in order (see lib/pattern.ts). */
  pattern?: string;
  // card
  cardholder?: string;
  cardNumber?: string;
  expiry?: string;
  cvv?: string;
  pin?: string;
  // shared
  totp?: string;
  notes?: string;
  fields?: CustomField[];
  folderId?: string | null;
  favorite?: boolean;
  /** Ask for the master password again before showing, copying, editing or sharing it. */
  reprompt?: boolean;
  /** Remind to change the password every this many days. */
  changeEvery?: number;
  passwordHistory?: PasswordHistoryEntry[];
  passwordChangedAt?: number;
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
  trashedAt?: number | null;
}

export interface VaultItem {
  id: string;
  revision: number;
  data: ItemData;
}

export interface FolderData {
  name: string;
  color?: string;
  createdAt: number;
}

export interface VaultFolder {
  id: string;
  revision: number;
  data: FolderData;
}

export interface GeneratedEntry {
  value: string;
  createdAt: number;
  kind: 'password' | 'passphrase' | 'pin';
}

export interface VaultSettings {
  generatorHistory: GeneratedEntry[];
  generator?: unknown;
}

export interface RawRecord {
  kind: 'item' | 'folder' | 'settings';
  id: string;
  data: string;
  revision: number;
  updatedAt: number;
}
