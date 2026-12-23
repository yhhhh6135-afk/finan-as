/* Gestor Financeiro — armazenamento local.
   Guarda tudo no IndexedDB do telemóvel. A app lê e escreve de forma síncrona
   numa cópia em memória (KV.get/set/remove); cada escrita segue logo para o IndexedDB.
   Na primeira abertura desta versão, copia os dados antigos do localStorage
   e guarda uma cópia de segurança dessa migração. */
(function () {
  const DB = 'gestor-financeiro', STORE = 'kv', SCHEMA = '2';
  const mem = new Map();
  let db = null, ok = false;

  const open = () => new Promise((res, rej) => {
    if (!('indexedDB' in self)) return rej(new Error('sem IndexedDB'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = (mode, fn) => new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), s = t.objectStore(STORE), out = fn(s);
    t.oncomplete = () => res(out && out.result);
    t.onerror = () => rej(t.error);
  });
  const readAll = () => new Promise((res, rej) => {
    const t = db.transaction(STORE, 'readonly'), s = t.objectStore(STORE), keys = s.getAllKeys(), vals = s.getAll();
    t.oncomplete = () => res(keys.result.map((k, i) => [k, vals.result[i]]));
    t.onerror = () => rej(t.error);
  });
  const lsKeys = () => { try { return Object.keys(localStorage).filter(k => k.startsWith('gf-')); } catch { return []; } };

  self.KV = {
    get(k) { return mem.has(k) ? mem.get(k) : null; },
    set(k, v) {
      v = String(v); mem.set(k, v);
      if (ok) tx('readwrite', s => s.put(v, k)).catch(() => {});
      else try { localStorage.setItem(k, v); } catch {}
    },
    remove(k) {
      mem.delete(k);
      if (ok) tx('readwrite', s => s.delete(k)).catch(() => {});
      else try { localStorage.removeItem(k); } catch {}
    },
    keys() { return [...mem.keys()]; },
    // grava já e espera (para usar antes de recarregar a página)
    setNow(k, v) { v = String(v); mem.set(k, v); if (ok) return tx('readwrite', s => s.put(v, k)); try { localStorage.setItem(k, v); } catch {} return Promise.resolve(); },
    // apaga todos os dados guardados (IndexedDB e restos no localStorage)
    async clear() { mem.clear(); if (ok) await tx('readwrite', s => s.clear()); try { for (const k of lsKeys()) localStorage.removeItem(k); } catch {} },
    get persistent() { return ok; },
    async init() {
      try {
        db = await open();
        for (const [k, v] of await readAll()) mem.set(k, v);
        ok = true;
        if (mem.get('gf-schema') !== SCHEMA) {
          const old = lsKeys();
          if (old.length) {
            const snap = {};
            for (const k of old) { const v = localStorage.getItem(k); snap[k] = v; if (!mem.has(k)) this.set(k, v); }
            this.set('backup:pre-v2', JSON.stringify({ criado: new Date().toISOString(), dados: snap }));
          }
          this.set('gf-schema', SCHEMA);
        }
      } catch {
        ok = false; // sem IndexedDB: continua a funcionar com o localStorage
        for (const k of lsKeys()) mem.set(k, localStorage.getItem(k));
      }
      try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
    }
  };
})();
