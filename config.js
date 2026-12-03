// Public settings for this Crossfade site. The publishable key is designed to be public;
// the database's row-level security rules decide what each signed-in person can see.
window.CF_CONFIG={
  supabaseUrl:'https://waqncqmhufiddexbqlzt.supabase.co',
  supabaseKey:'sb_publishable_JiVPLuNgz5CzPWgTb2u4hA_8yQKnNc5',
  // Spotify app Client ID (developer.spotify.com). Public by design; leave '' to hide Spotify.
  spotifyClientId:'c79d7ddac65047288c01b1d545cf5cbb',
  // Direct Apple Music connection needs a paid Apple Developer membership + server setup. Off: Apple Music comes in via FastScrobbler → ListenBrainz.
  appleDirect:false,
};
