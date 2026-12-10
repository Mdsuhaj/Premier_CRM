// Per-tab login.
//
// The app stores the login (token / role / user …) in localStorage, which is
// SHARED by every tab of the browser — so logging in as Checker in tab 2 also
// changed Maker in tab 1 after a refresh.
//
// This redirects ONLY those login keys to sessionStorage, which is separate for
// each tab. Every other key (theme, carts, drafts …) still uses localStorage as
// before. No other file needs to change.
const TAB_KEYS = new Set(["token", "role", "user", "assignedArea", "Taluk", "District", "premier_category"]);

const proto = Storage.prototype;
const rawGet = proto.getItem;
const rawSet = proto.setItem;
const rawRemove = proto.removeItem;

const isTabKey = (storage, key) => storage === window.localStorage && TAB_KEYS.has(String(key));

proto.getItem = function (key) {
  return rawGet.call(isTabKey(this, key) ? window.sessionStorage : this, key);
};
proto.setItem = function (key, value) {
  return rawSet.call(isTabKey(this, key) ? window.sessionStorage : this, key, value);
};
proto.removeItem = function (key) {
  return rawRemove.call(isTabKey(this, key) ? window.sessionStorage : this, key);
};

// Old logins saved in the shared localStorage before this change are ignored,
// so remove them to avoid confusion (everyone just logs in once again).
TAB_KEYS.forEach((k) => rawRemove.call(window.localStorage, k));