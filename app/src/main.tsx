import { render } from 'preact';
import './styles.css';
import { App } from './App';
import { DemoApi } from './demoApi';
import { SupabaseApi } from './supabaseApi';
import { NotConfigured } from './screens/Auth';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

const root = document.getElementById('app')!;
const demo = import.meta.env.VITE_DEMO === '1' || new URLSearchParams(location.search).has('demo');

if ('serviceWorker' in navigator && !demo && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

(async () => {
  if (demo) {
    render(<App api={new DemoApi()} />, root);
  } else if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    render(<NotConfigured />, root);
  } else {
    const api = new SupabaseApi(SUPABASE_URL, SUPABASE_ANON_KEY);
    await api.init();
    render(<App api={api} />, root);
  }
})();
