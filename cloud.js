/* BEANIES — cloud: anonymous account, email linking, cloud save, friends leaderboard (Supabase) */
window.BeaniesCloud = (() => {
  const URL = 'https://ppmloooqzfvoajtnrdgk.supabase.co';
  const KEY = 'sb_publishable_9b8hb8mF3ZRHi_3ZXQK95w_etoxOavq';
  let sb = null, user = null, status = 'offline', profile = null;

  try {
    sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'beanies-auth', detectSessionInUrl: false } });
  } catch (e) { sb = null; }

  const randomCode = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)]; return s.slice(0, 3) + '-' + s.slice(3); };

  async function init() {
    if (!sb) return null;
    try {
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const { data, error } = await sb.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
      user = session.user; status = 'online';
      return user;
    } catch (e) { console.warn('cloud init', e); status = 'offline'; return null; }
  }

  async function ensureProfile(nickname, chain) {
    if (!user) return null;
    const { data } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (data) {
      profile = data;
      if (nickname && (data.nickname !== nickname || data.chain !== chain)) {
        await sb.from('profiles').update({ nickname, chain }).eq('id', user.id);
        profile = { ...data, nickname, chain };
      }
      return profile;
    }
    for (let i = 0; i < 5; i++) {
      const row = { id: user.id, nickname: nickname || 'Barista', chain: chain || 'My Coffee', friend_code: randomCode() };
      const { data: ins, error } = await sb.from('profiles').insert(row).select().single();
      if (!error) { profile = ins; return profile; }
    }
    return null;
  }

  async function pushSave(S, value, cups) {
    if (!user) return false;
    try {
      const now = new Date().toISOString();
      await sb.from('saves').upsert({ user_id: user.id, data: S, updated_at: now });
      await sb.from('profiles').update({ value: Math.max(0, Math.round(value)), cups, nickname: S.profile.nick, chain: S.profile.chain, updated_at: now }).eq('id', user.id);
      return true;
    } catch (e) { return false; }
  }

  async function pullSave() {
    if (!user) return null;
    const { data } = await sb.from('saves').select('data,updated_at').eq('user_id', user.id).maybeSingle();
    return data ? data.data : null;
  }

  async function leaderboard() {
    if (!user) return null;
    const { data: fr } = await sb.from('friends').select('friend_id').eq('user_id', user.id);
    const ids = [user.id, ...(fr || []).map(f => f.friend_id)];
    const { data: friends } = await sb.from('profiles').select('id,nickname,chain,value,cups').in('id', ids).order('value', { ascending: false });
    const { data: global } = await sb.from('profiles').select('id,nickname,chain,value,cups').order('value', { ascending: false }).limit(25);
    return { friends: friends || [], global: global || [], me: user.id };
  }

  async function addFriend(code) {
    if (!user) return { ok: false, error: 'offline' };
    const { data, error } = await sb.rpc('add_friend', { code });
    if (error) return { ok: false, error: error.message };
    return data;
  }

  // link the current (anonymous) account to an email → code arrives by email
  async function linkEmail(email) {
    const { error } = await sb.auth.updateUser({ email });
    return error ? error.message : null;
  }
  async function verifyLink(email, token) {
    const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email_change' });
    if (!error && data.user) user = data.user;
    return error ? error.message : null;
  }
  // sign in on another device with an email that is already linked
  async function sendCode(email) {
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    return error ? error.message : null;
  }
  async function verifyCode(email, token) {
    const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) return error.message;
    user = data.user; status = 'online'; profile = null;
    return null;
  }

  return {
    init, ensureProfile, pushSave, pullSave, leaderboard, addFriend, linkEmail, verifyLink, sendCode, verifyCode,
    get status() { return status; }, get user() { return user; }, get profile() { return profile; },
    get email() { return user && !user.is_anonymous ? (user.email || user.new_email || null) : null; },
  };
})();
