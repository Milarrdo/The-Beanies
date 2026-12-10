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

  async function pushSave(S, value, cups, city) {
    if (!user) return false;
    try {
      const now = new Date().toISOString();
      await sb.from('saves').upsert({ user_id: user.id, data: S, updated_at: now });
      const row = { value: Math.max(0, Math.round(value)), cups, nickname: S.profile.nick, chain: S.profile.chain, updated_at: now };
      const { error } = await sb.from('profiles').update({ ...row, city }).eq('id', user.id);
      if (error) await sb.from('profiles').update(row).eq('id', user.id);   // city column not added yet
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
    const { data: friends } = await sb.from('profiles').select('*').in('id', ids).order('value', { ascending: false });
    const { data: global } = await sb.from('profiles').select('*').order('value', { ascending: false }).limit(25);
    return { friends: friends || [], global: global || [], me: user.id };
  }

  async function likeCity(target) {
    if (!user) return { ok: false };
    const { data, error } = await sb.rpc('like_city', { target });
    if (error) return { ok: false, error: error.message };
    return data;
  }
  async function addFriend(code) {
    if (!user) return { ok: false, error: 'offline' };
    const { data, error } = await sb.rpc('add_friend', { code });
    if (error) return { ok: false, error: error.message };
    return data;
  }

  // turn the guest account into a permanent one (email + password)
  async function linkEmail(email, password) {
    const { data, error } = await sb.auth.updateUser({ email, password });
    if (error) return { error: error.message };
    if (data.user) user = data.user;
    return { confirmNeeded: !!(data.user && data.user.new_email && !data.user.email) };
  }
  // sign in on another device
  async function signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return error.message;
    user = data.user; status = 'online'; profile = null;
    return null;
  }

  return {
    init, ensureProfile, pushSave, pullSave, leaderboard, addFriend, likeCity, linkEmail, signIn,
    get status() { return status; }, get user() { return user; }, get profile() { return profile; },
    get email() { return user && !user.is_anonymous ? (user.email || user.new_email || null) : null; },
  };
})();
