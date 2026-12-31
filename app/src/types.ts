export type Kind = 'interval' | 'event' | 'per_unit';
export type Status = 'available' | 'overdue' | 'peak' | 'locked' | 'waiting' | 'maxed';

export interface Household {
  id: string;
  name: string;
  join_code: string;
  timezone: string;
  lock_fraction: number;
  cap: number;
  season_start: string; // YYYY-MM-DD: vanaf deze maand tellen gewonnen maanden mee
  widget_key?: string;
}

export interface Member {
  user_id: string;
  household_id: string;
  display_name: string;
  color: string;
}

export interface Task {
  id: string;
  name: string;
  room: string;
  kind: Kind;
  base_points: number;
  peak_days: number | null;
  never_lock: boolean;
  done_definition: string[];
  unit_label: string | null;
  max_units: number | null;
  requires_task_id: string | null;
  sort: number;
}

export interface BoardTask extends Task {
  points: number;
  factor: number;
  status: Status;
  last_done_at: string | null;
  last_user: string | null;
  unlock_at: string | null;
}

export interface Completion {
  id: string;
  task_id: string | null; // null = losse klus
  user_id: string;
  partner_id: string | null;
  done_at: string;
  quantity: number;
  points: number;
  task_name: string;
  unit_label: string | null;
}

export type ChangeKind = 'update_task' | 'add_task' | 'remove_task' | 'update_rules';

// Eén regel uit het logboek van instellingen. Wijzigingen gelden altijd meteen.
export interface Change {
  id: string;
  proposed_by: string;
  kind: ChangeKind;
  task_id: string | null;
  label: string | null;
  payload: Record<string, unknown>;
  previous: Record<string, unknown>;
  created_at: string;
}

// Eén afvinking uit een hele maand, voor de Wrapped. `at` is Nederlandse tijd.
export interface LogRow {
  id: string;
  task_id: string | null;
  name: string;
  room: string;
  custom: boolean;
  user_id: string;
  partner_id: string | null;
  at: string;
  quantity: number;
  unit_label: string | null;
  points: number;
  factor: number;
}

export interface Standing {
  month: string; // YYYY-MM-01
  user_id: string;
  points: number;
  tasks: number;
}

export interface Snapshot {
  household: Household;
  members: Member[];
  board: BoardTask[];
  feed: Completion[];
  standings: Standing[];
  changes: Change[];
}

export interface Api {
  readonly demo: boolean;
  userId(): string | null;
  // 'offline' = we konden het niet navragen; de inlog op dit toestel blijft dan gewoon staan.
  checkLogin(): Promise<'in' | 'out' | 'offline'>;
  reachable(): Promise<boolean>; // antwoordt de server?
  onAuthChange(cb: () => void): void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  hasHousehold(): Promise<boolean>;
  createHousehold(displayName: string): Promise<void>;
  joinHousehold(code: string, displayName: string): Promise<void>;
  load(): Promise<Snapshot>;
  complete(taskId: string, quantity: number, together: boolean): Promise<Completion>;
  completeCustom(name: string, points: number, together: boolean): Promise<Completion>;
  undo(completionId: string): Promise<void>;
  change(kind: ChangeKind, taskId: string | null, payload: Record<string, unknown>): Promise<void>;
  monthLog(month: string): Promise<LogRow[]>; // month = YYYY-MM-01
  subscribe(cb: () => void): () => void;
  push: PushApi;
  account: AccountApi;
  rotateWidgetKey(): Promise<void>;
  widgetBase(): string | null;
  switchUser?(): void; // alleen demo
}

export interface Passkey {
  id: string;
  name: string;
  created_at: string;
}

// Inloggen met vingerafdruk of gezichtsscan (passkey), en je eigen wachtwoord.
export interface AccountApi {
  passkeySupported(): boolean;
  passkeySignIn(): Promise<void>;
  passkeyAdd(): Promise<void>;
  passkeys(): Promise<Passkey[]>;
  passkeyRemove(id: string): Promise<void>;
  email(): Promise<string>;
  setPassword(password: string): Promise<void>;
}

export interface PushApi {
  state(): Promise<'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'>;
  enable(): Promise<void>;
}
