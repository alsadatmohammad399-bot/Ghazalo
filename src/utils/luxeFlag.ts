/** Preview flag for the light luxe look: ?luxe=1 turns it on for the session, ?luxe=0 turns it off.
 *  Kept in one place so pages outside the owner routes (the menu preview) can read the same switch. */
export function luxePreviewFlag(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get('luxe');
    if (q === '1') sessionStorage.setItem('gz-luxe', '1');
    if (q === '0') sessionStorage.removeItem('gz-luxe');
    return sessionStorage.getItem('gz-luxe') === '1';
  } catch {
    return false;
  }
}
