import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import type { Api, BoardTask, Change, ChangeKind, Completion, Household, LogRow, Member, Snapshot, Standing } from './types';

export const OFFLINE = 'Geen verbinding. Probeer het zo nog eens.';
const codes: Record<string, string> = {
  passkey_disabled: 'Inloggen met vingerafdruk of Face ID staat nog uit in Supabase.',
  too_many_passkeys: 'Je hebt het maximum aantal toestellen bereikt. Verwijder er eerst een.',
  webauthn_credential_exists: 'Dit toestel staat er al bij.',
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: 'Dit toestel staat er al bij.',
  webauthn_credential_not_found: 'Dit toestel is niet (meer) bekend. Log in met je wachtwoord en zet het bij Regels opnieuw aan.',
  webauthn_challenge_expired: 'Dat duurde te lang. Probeer het nog eens.',
  webauthn_challenge_not_found: 'Dat duurde te lang. Probeer het nog eens.',
  webauthn_verification_failed: 'Dat lukte niet. Probeer het nog eens.',
  same_password: 'Dat is al je wachtwoord. Kies een ander.',
};

const nice = (e: unknown): Error => {
  const m = (e as { message?: string })?.message ?? String(e);
  const { code, name } = (e ?? {}) as { code?: string; name?: string };
  if (code && codes[code]) return new Error(codes[code]);
  if (name === 'NotAllowedError' || code === 'ERROR_CEREMONY_ABORTED') return new Error('Geannuleerd, of dit toestel heeft nog geen vingerafdruk of Face ID voor de app.');
  if (/Invalid login credentials/i.test(m)) return new Error('E-mail of wachtwoord klopt niet');
  if (/already registered/i.test(m)) return new Error('Dit e-mailadres heeft al een account. Log in.');
  if (/Password should be/i.test(m)) return new Error('Kies een wachtwoord van minstens 6 tekens');
  if (/signups? not allowed|signup.*disabled/i.test(m)) return new Error('Nieuwe accounts staan uit. Log in met je bestaande account.');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return new Error(OFFLINE);
  return new Error(m);
};

export class SupabaseApi implements Api {
  readonly demo = false;
  private sb: SupabaseClient;
  private uid: string | null = null;
  private hhId: string | null = null;
  private checking = false;

  private url: string;
  private key: string;

  constructor(url: string, key: string) {
    this.url = url.replace(/\/$/, '');
    this.key = key;
    this.sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, experimental: { passkey: true } } });
  }

  // Zonder verbinding kan een verlopen sessie niet ververst worden. Supabase geeft dan "geen sessie"
  // terug, terwijl hij nog gewoon in de opslag staat. Dat is dus niet hetzelfde als uitgelogd zijn.
  async checkLogin() {
    this.checking = true;
    const ask = this.sb.auth.getSession().then(({ data, error }) => {
      this.uid = data.session?.user.id ?? null;
      return this.uid ? 'in' as const : isAuthRetryableFetchError(error) ? 'offline' as const : 'out' as const;
    });
    // Supabase probeert het zelf zo'n 25 seconden; zo lang laten we niemand naar een leeg scherm kijken.
    const slow = new Promise<'offline'>((r) => { setTimeout(() => r('offline'), 6000); });
    const res = await Promise.race([ask, slow]).finally(() => { this.checking = false; });
    if (res === 'in') navigator.storage?.persist?.().catch(() => {}); // vraag de telefoon de inlog niet op te ruimen
    return res;
  }

  async reachable() {
    const stop = new AbortController();
    const t = setTimeout(() => stop.abort(), 5000);
    try {
      const r = await fetch(`${this.url}/auth/v1/health`, { headers: { apikey: this.key }, cache: 'no-store', signal: stop.signal });
      return r.status < 500;
    } catch { return false; } finally { clearTimeout(t); }
  }

  userId() { return this.uid; }

  onAuthChange(cb: () => void) {
    this.sb.auth.onAuthStateChange((e, session) => {
      if (e === 'INITIAL_SESSION' || this.checking) return; // checkLogin() handelt de start af
      const id = session?.user.id ?? null;
      if (id !== this.uid) { this.uid = id; this.hhId = null; setTimeout(cb, 0); }
    });
  }

  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw nice(error);
  }

  async signUp(email: string, password: string) {
    const { data, error } = await this.sb.auth.signUp({ email: email.trim(), password });
    if (error) throw nice(error);
    if (!data.session) throw new Error('Account gemaakt. Zet in Supabase "Confirm email" uit, of bevestig via de mail en log dan in.');
  }

  // Alleen dit toestel; je andere toestellen blijven ingelogd.
  async signOut() { await this.sb.auth.signOut({ scope: 'local' }); }

  account = {
    passkeySupported: () => 'PublicKeyCredential' in window,
    passkeySignIn: async () => {
      const { error } = await this.sb.auth.signInWithPasskey();
      if (error) throw nice(error);
    },
    passkeyAdd: async () => {
      const { error } = await this.sb.auth.registerPasskey();
      if (error) throw nice(error);
    },
    passkeys: async () => {
      const { data, error } = await this.sb.auth.passkey.list();
      if (error) throw nice(error);
      return (data ?? []).map((p) => ({ id: p.id, name: p.friendly_name || 'Toestel', created_at: p.created_at }));
    },
    passkeyRemove: async (id: string) => {
      const { error } = await this.sb.auth.passkey.delete({ passkeyId: id });
      if (error) throw nice(error);
    },
    email: async () => (await this.sb.auth.getSession()).data.session?.user.email ?? '',
    setPassword: async (password: string) => {
      const { error } = await this.sb.auth.updateUser({ password });
      if (error) throw nice(error);
    },
  };

  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw nice(error);
    return data as T;
  }

  async hasHousehold() {
    const { data, error } = await this.sb.from('members').select('household_id').eq('user_id', this.uid!).maybeSingle();
    if (error) throw nice(error);
    this.hhId = data?.household_id ?? null;
    return !!this.hhId;
  }

  async createHousehold(displayName: string) {
    await this.rpc('create_household', { p_display_name: displayName });
  }

  async joinHousehold(code: string, displayName: string) {
    await this.rpc('join_household', { p_code: code, p_display_name: displayName });
  }

  async load(): Promise<Snapshot> {
    if (!this.hhId) await this.hasHousehold();
    const [hh, mem, board, feed, st, changes] = await Promise.all([
      this.sb.from('households').select('*').single(),
      this.sb.from('members').select('*').order('created_at'),
      this.sb.rpc('board'),
      this.sb.from('completions').select('id, task_id, custom_name, user_id, partner_id, done_at, quantity, points, tasks(name, unit_label)').order('done_at', { ascending: false }).limit(300),
      this.sb.rpc('standings'),
      this.sb.from('proposals').select('id, proposed_by, kind, task_id, label, payload, previous, created_at').in('status', ['applied', 'accepted']).order('created_at', { ascending: false }).limit(200),
    ]);
    for (const r of [hh, mem, board, feed, st, changes]) if (r.error) throw nice(r.error);
    return {
      household: hh.data as Household,
      members: mem.data as Member[],
      board: (board.data as BoardTask[]).map((t) => ({ ...t, factor: Number(t.factor) })),
      feed: (feed.data as any[]).map((c) => ({ ...c, task_name: c.custom_name ?? c.tasks?.name ?? '?', unit_label: c.tasks?.unit_label ?? null })) as Completion[],
      standings: (st.data as any[]).map((s) => ({ ...s, points: Number(s.points), tasks: Number(s.tasks) })) as Standing[],
      changes: changes.data as Change[],
    };
  }

  private notify(type: string, id: string) {
    // Melding naar de ander; mag stil mislukken.
    this.sb.functions.invoke('notify', { body: { type, id } }).catch(() => {});
  }

  async complete(taskId: string, quantity: number, together: boolean): Promise<Completion> {
    const c = await this.rpc<any>('complete_task', { p_task_id: taskId, p_quantity: quantity, p_together: together });
    this.notify('completion', c.id);
    return { ...c, task_name: '', unit_label: null };
  }

  async completeCustom(name: string, points: number, together: boolean): Promise<Completion> {
    const c = await this.rpc<any>('complete_custom', { p_name: name, p_points: points, p_together: together });
    this.notify('completion', c.id);
    return { ...c, task_name: c.custom_name, unit_label: null };
  }

  async undo(id: string) {
    const undoId = await this.rpc<string>('undo_completion', { p_completion_id: id });
    if (undoId) this.notify('undo', undoId);
  }

  async change(kind: ChangeKind, taskId: string | null, payload: Record<string, unknown>) {
    const p = await this.rpc<{ id: string }>('propose_change', { p_kind: kind, p_task_id: taskId, p_payload: payload });
    this.notify('change', p.id);
  }

  async monthLog(month: string): Promise<LogRow[]> {
    const rows = await this.rpc<any[]>('month_log', { p_month: month });
    return rows.map(({ local_at, ...r }) => ({ ...r, at: local_at, factor: Number(r.factor) }));
  }

  async rotateWidgetKey() { await this.rpc('rotate_widget_key'); }
  widgetBase() { return `${this.url}/functions/v1/widget`; }

  subscribe(cb: () => void) {
    let t: number | undefined;
    const fire = () => { clearTimeout(t); t = window.setTimeout(cb, 250); };
    const hh = this.hhId;
    const ch = this.sb.channel(`hh-${hh}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'completions', filter: `household_id=eq.${hh}` }, fire)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proposals', filter: `household_id=eq.${hh}` }, fire)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'undos', filter: `household_id=eq.${hh}` }, fire)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: `household_id=eq.${hh}` }, fire)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `household_id=eq.${hh}` }, fire)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'households', filter: `id=eq.${hh}` }, fire)
      .subscribe();
    return () => { this.sb.removeChannel(ch); };
  }

  push = {
    state: async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return isIos() && !isStandalone() ? 'needs-install' as const : 'unsupported' as const;
      }
      if (isIos() && !isStandalone()) return 'needs-install' as const;
      if (Notification.permission === 'denied') return 'denied' as const;
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      return sub && Notification.permission === 'granted' ? 'on' as const : 'off' as const;
    },
    enable: async () => {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Meldingen zijn niet toegestaan');
      const reg = await navigator.serviceWorker.ready;
      const { data, error } = await this.sb.functions.invoke('notify', { method: 'GET' });
      if (error || !data?.publicKey) throw new Error('Kon de meldingenserver niet bereiken');
      const sub = (await reg.pushManager.getSubscription()) ??
        await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.publicKey) });
      const j = sub.toJSON();
      const { error: e2 } = await this.sb.from('push_subscriptions').upsert(
        { user_id: this.uid, endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth }, { onConflict: 'endpoint' });
      if (e2) throw nice(e2);
      await this.sb.functions.invoke('notify', { body: { type: 'test' } });
    },
  };
}

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
