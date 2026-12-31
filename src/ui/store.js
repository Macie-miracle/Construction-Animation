// Projects live in this browser's IndexedDB. A page opened as a portable export carries its own project.
let db; const open = () => db ||= new Promise((y, n) => { const r = indexedDB.open('construction-animation', 1); r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' }); r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
const tx = async (m, f) => { const s = (await open()).transaction('projects', m).objectStore('projects'), r = f(s); return new Promise((y, n) => { r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); }); };
export const store = {
  ok: true, async all() { try { return await tx('readonly', s => s.getAll()); } catch { this.ok = false; return []; } }, async get(id) { try { return await tx('readonly', s => s.get(id)); } catch { this.ok = false; return null; } },
  async put(p) { try { await tx('readwrite', s => s.put(structuredClone(p))); return true; } catch { this.ok = false; return false; } }, async del(id) { try { await tx('readwrite', s => s.delete(id)); } catch { this.ok = false; } },
};
export const pref = { get(k) { try { return JSON.parse(localStorage.getItem('ca-' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('ca-' + k, JSON.stringify(v)); } catch { /* storage may be blocked */ } } };
/** Save a file: through the host page when it offers downloads, otherwise a normal browser download. */
export async function saveFile(name, data, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (window.claude?.use) { const d = await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 8000))]); if (!d) throw new Error('This view does not allow file downloads. Open the page on its own or run the app locally.'); await d.save({ filename: name, data: blob }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}
export const b64e = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
export const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
