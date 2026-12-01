export const bus = new EventTarget();
export function emit(type, detail) { bus.dispatchEvent(new CustomEvent(type, { detail })); }
export function toast(title, msg = '', kind = 'info') { emit('toast', { title, msg, kind }); }
