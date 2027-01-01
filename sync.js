/* Lapisan online untuk Aplikasi Kunjungan Rumah. Isi aplikasi asli tidak diubah:
   berkas ini hanya mengamati penyimpanan data lalu menyamakannya dengan server. */
(function () {
  'use strict';
  var KEY = 'posyanduData', TKEY = 'posyanduTargets';
  var proto = Storage.prototype, rawGet = proto.getItem, rawSet = proto.setItem, rawRemove = proto.removeItem;
  var lsGet = function (k) { return rawGet.call(localStorage, k); };
  var lsSet = function (k, v) { rawSet.call(localStorage, k, v); };
  var lsDel = function (k) { rawRemove.call(localStorage, k); };
  var J = function (s, d) { try { return JSON.parse(s) || d; } catch (e) { return d; } };

  // ---------- penyimpanan data di IndexedDB (kapasitas jauh lebih besar dari localStorage) ----------
  var cache = '[]', qcache = '[]', db = null, writing = Promise.resolve();
  function openDB() {
    return new Promise(function (ok, no) {
      var r = indexedDB.open('kurasi_kr', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { db = r.result; var st = db.transaction('kv').objectStore('kv'), g = st.get(KEY), h = st.get('queue');
        h.onsuccess = function () { cache = g.result || lsGet(KEY) || '[]'; qcache = h.result || '[]'; ok(); }; h.onerror = no; };
      r.onerror = no;
    }).catch(function () { db = null; cache = lsGet(KEY) || '[]'; qcache = lsGet('kr_queue') || '[]'; });
  }
  function persist(v) { cache = v; simpan(KEY, v, KEY); }
  function simpan(k, v, lsKey) {
    if (!db) { lsSet(lsKey, v); return; }
    writing = new Promise(function (ok) {
      var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k);
      tx.oncomplete = ok; tx.onerror = tx.onabort = function () { alert('PERINGATAN: data gagal disimpan di HP ini. Jangan tutup aplikasi, hubungi pemegang program.'); ok(); };
    });
  }

  // ---------- antrean perubahan yang belum terkirim ----------
  var queue = function () { return J(qcache, []); };
  var setQueue = function (q) { qcache = JSON.stringify(q); simpan('queue', qcache, 'kr_queue'); };
  var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };
  var norm = function (t) { return String(t || '').trim().toLowerCase(); };
  var sama = function (a, b) { return norm(a.nama) === norm(b.nama) && norm(a.tglLahir) === norm(b.tglLahir); };
  function cari(rec, t, idx) {
    var a = (rec && rec.anggota) || [];
    if (a[idx] && sama(a[idx], t)) return a[idx];
    return a.filter(function (m) { return sama(m, t); })[0] || null;
  }
  var tanpaTL = function (r) { return JSON.stringify(r, function (k, v) { return k === 'tindakLanjut' ? undefined : v; }); };

  function diff(oldList, newList) {
    var ops = [], lama = {};
    oldList.forEach(function (r) { lama[r.id] = r; });
    newList.forEach(function (r) {
      var o = lama[r.id]; delete lama[r.id];
      if (!o || tanpaTL(o) !== tanpaTL(r)) ops.push({ t: 'put', id: r.id, rec: r });
      if (o && J(lsGet('kr_user'), {}).peran !== 'kader') (r.anggota || []).forEach(function (m, i) {
        var om = cari(o, m, i) || {};
        if (JSON.stringify(om.tindakLanjut || null) !== JSON.stringify(m.tindakLanjut || null))
          ops.push({ t: 'tl', id: r.id, idx: i, nama: m.nama, tglLahir: m.tglLahir || '', tl: m.tindakLanjut || null });
      });
    });
    Object.keys(lama).forEach(function (id) { ops.push({ t: 'del', id: lama[id].id }); });
    return ops;
  }
  function enqueue(ops) {
    if (!ops.length) return;
    var q = queue();
    ops.forEach(function (op) {
      op.uid = uid();
      q = q.filter(function (x) {
        if (op.t === 'target') return !(x.t === 'target' && x.key === op.key);
        if (x.id !== op.id) return true;
        if (op.t === 'del') return false;
        if (op.t === 'put') return !(x.t === 'put' || x.t === 'del');
        return !(x.t === 'tl' && x.nama === op.nama && x.tglLahir === op.tglLahir);
      });
      q.push(op);
    });
    setQueue(q);
    setTimeout(sync, 300);
  }

  proto.getItem = function (k) { return (this === localStorage && k === KEY) ? cache : rawGet.call(this, k); };
  proto.setItem = function (k, v) {
    if (this === localStorage && k === KEY) { var old = J(cache, []); persist(String(v)); enqueue(diff(old, J(v, []))); return; }
    if (this === localStorage && k === TKEY) {
      var a = J(lsGet(TKEY), {}), b = J(v, {}), ops = [];
      Object.keys(b).forEach(function (key) { if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) ops.push({ t: 'target', key: key, val: b[key] }); });
      rawSet.call(this, k, v); enqueue(ops); return;
    }
    rawSet.call(this, k, v);
  };
  // "Hapus Semua Data" hanya membersihkan HP ini; data di server tetap aman lalu diunduh ulang
  proto.removeItem = function (k) {
    if (this === localStorage && k === KEY) {
      generasi++; persist('[]'); lsDel('kr_rev');
      setTimeout(function () { alert('Data di HP ini dibersihkan. Data di server TIDAK dihapus dan akan diunduh kembali.'); sync(); }, 300);
      return;
    }
    rawRemove.call(this, k);
  };

  // ---------- terapkan data server ke HP ----------
  function sibukDipakai() {
    var buka = function (id) { var el = document.getElementById(id); return el && !el.classList.contains('hidden'); };
    var edit = document.getElementById('editRecordId');
    return (edit && edit.value) || buka('pfModal') || buka('ckModal');
  }
  function gabung(res) {
    var list = res.full ? [] : J(cache, []), urut = J(cache, []).map(function (r) { return String(r.id); });
    var map = new Map(list.map(function (r) { return [String(r.id), r]; }));
    res.removed.forEach(function (id) { map.delete(String(id)); });
    res.records.forEach(function (r) { map.set(String(r.id), r); });
    queue().forEach(function (op) {          // perubahan yang belum terkirim tetap dipertahankan
      if (op.t === 'put') map.set(String(op.id), op.rec);
      else if (op.t === 'del') map.delete(String(op.id));
      else if (op.t === 'tl') { var m = cari(map.get(String(op.id)), op, op.idx); if (m) { if (op.tl) m.tindakLanjut = op.tl; else delete m.tindakLanjut; } }
    });
    var out = [];
    urut.forEach(function (id) { if (map.has(id)) { out.push(map.get(id)); map.delete(id); } });
    map.forEach(function (r) { out.push(r); });
    var targets = res.full ? {} : J(lsGet(TKEY), {});
    Object.assign(targets, res.targets);
    queue().forEach(function (op) { if (op.t === 'target') targets[op.key] = op.val; });
    var baru = JSON.stringify(out), tbaru = JSON.stringify(targets);
    var berubah = baru !== cache || tbaru !== (lsGet(TKEY) || '{}');
    persist(baru); lsSet(TKEY, tbaru);
    if (berubah) refresh();
  }
  function refresh() {
    try {
      var sel = ['dashFilterTahun', 'filterTahun', 'filterKader'].map(function (id) { var e = document.getElementById(id); return e && [e, e.value]; });
      populateTahunDropdown(); updateFilterKaderDropdown();
      sel.forEach(function (s) { if (s) s[0].value = s[1]; });
      updateDashboard(); renderAllDataTabs();
      if (!document.getElementById('tabPustu').classList.contains('hidden')) { pfInitFilters(); renderPustuList(); }
    } catch (e) { console.error(e); }
  }

  // ---------- sinkronisasi ----------
  var busy = false, again = false, generasi = 0;
  function call(body) {
    return fetch(window.KURASI_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }
  function sync() {
    var kode = lsGet('kr_kode');
    if (!kode) return;
    if (busy) { again = true; return; }
    if (!navigator.onLine) return status('offline');
    busy = true;
    var kirim = queue().filter(function (o) { return !o.ditolak; }).slice(0, 40);
    var tunda = sibukDipakai(), gen = generasi;
    status('kirim');
    call({ kode: kode, since: Number(lsGet('kr_rev') || 0), ops: kirim }).then(function (res) {
      if (lsGet('kr_kode') !== kode) return;
      if (gen !== generasi) { again = true; return; }   // data HP baru saja dibersihkan: ulangi dari awal
      if (!res.ok) {
        if (res.error === 'KODE') { status('error', 'Kode tidak berlaku'); login('Kode akses tidak berlaku. Data yang belum terkirim tetap tersimpan.'); return; }
        throw new Error(res.error);
      }
      var tolak = new Set(res.rejected), terkirim = new Set(kirim.map(function (o) { return o.uid; }));
      var ditolakPut = 0, ditolakLain = 0;
      var q = queue().filter(function (o) {
        if (!terkirim.has(o.uid)) return true;
        if (!tolak.has(o.uid)) return false;
        if (o.t === 'put' && res.user.peran !== 'pustu') { o.ditolak = true; ditolakPut++; return true; }
        if (o.t !== 'put') ditolakLain++;
        return false;
      });
      setQueue(q);
      var pindah = wilayah(J(lsGet('kr_user'), null)) !== wilayah(res.user);
      lsSet('kr_user', JSON.stringify(res.user));
      if (pindah) { lsSet('kr_rev', '0'); writing.then(function () { location.reload(); }); return; }
      if (!tunda && !sibukDipakai()) { gabung(res); lsSet('kr_rev', String(res.rev)); }
      if (ditolakLain) lsSet('kr_rev', '0');
      if (ditolakPut) alert(ditolakPut + ' data TIDAK terkirim karena desa/posyandunya berbeda dengan kode akses Anda (' + res.user.desa + ' / ' + res.user.posyandu + ').\nBuka data tersebut, perbaiki desa/posyandu, lalu simpan ulang.');
      if (ditolakLain) { alert('Sebagian perubahan tidak diizinkan untuk peran Anda dan dibatalkan.'); again = true; }
      if (q.some(function (o) { return !o.ditolak; }) && kirim.length) again = true;
      if (res.more) again = true;
      status('ok');
    }).catch(function (e) { console.warn(e); status('error', 'Belum tersambung'); })
      .then(function () { busy = false; if (again) { again = false; setTimeout(sync, 500); } });
  }

  // ---------- kunci wilayah kerja sesuai kode akses ----------
  var wilayah = function (u) { return u ? [u.peran, u.desa, u.posyandu].join('|') : ''; };
  var akun = null;   // kader/pustu yang sedang dipakai
  function batasiWilayah() {
    var u = J(lsGet('kr_user'), null);
    if (!u || u.peran === 'admin') return;
    var daftar = masterData[u.desa];
    if (!daftar || (u.peran === 'kader' && daftar.indexOf(u.posyandu) < 0)) {
      alert('Desa/posyandu pada kode akses ini tidak cocok dengan daftar aplikasi. Hubungi pemegang program.');
      return;
    }
    akun = u;
    Object.keys(masterData).forEach(function (d) { if (d !== u.desa) delete masterData[d]; });
    if (u.peran === 'kader') masterData[u.desa] = [u.posyandu];
  }
  function pilih(id, nilai) {
    var el = document.getElementById(id);
    if (!el) return;
    var ada = Array.prototype.filter.call(el.options, function (o) { return o.value === nilai; })[0];
    if (!ada) { ada = new Option(nilai, nilai); el.add(ada); }
    ada.defaultSelected = true; el.value = nilai; el.disabled = true;
    el.style.background = '#f1f5f9';
  }
  function kunci() {
    if (!akun) return;
    ['namaDesa', 'dashFilterDesa', 'filterDesa', 'pfDesa', 'modalDesa'].forEach(function (id) { pilih(id, akun.desa); });
    if (akun.peran !== 'kader') {
      // Pustu memilih posyandu hanya di desanya
      ['updateDashPosyanduDropdown', 'updateFilterPosyanduDropdown'].forEach(function (f) {
        var el = document.getElementById(f === 'updateDashPosyanduDropdown' ? 'dashFilterPosyandu' : 'filterPosyandu');
        if (el.options.length <= 1) window[f]();
      });
      return;
    }
    if (document.getElementById('namaPosyandu').value !== akun.posyandu) updatePosyanduDropdown();
    ['namaPosyandu', 'dashFilterPosyandu', 'filterPosyandu', 'modalPosyandu'].forEach(function (id) { pilih(id, akun.posyandu); });
  }
  function pasangKunci() {
    if (!akun) return;
    // kunci lagi setiap kali aplikasi membuat ulang atau mengosongkan pilihan
    ['cancelEdit', 'switchTab', 'pfInitFilters', 'toggleTargetModal'].forEach(function (nama) {
      var asli = window[nama];
      window[nama] = function () {
        var hasil = asli.apply(this, arguments);
        kunci();
        if (nama === 'cancelEdit') suggestNoUrutRumah();
        if (nama === 'toggleTargetModal' && akun.peran === 'kader') loadTargetModalValues();
        return hasil;
      };
    });
    if (akun.peran === 'pustu') {   // Pustu hanya mengisi tindak lanjut
      var st = document.createElement('style');
      st.textContent = '#tabFormBtn,[onclick="toggleTargetModal(true)"],[onclick^="editFamilyRecord"],[onclick^="deleteRecord"]{display:none!important}';
      document.head.appendChild(st);
    }
    if (akun.peran === 'kader') {   // menu Tindak Lanjut: kader hanya melihat (dan mencetak)
      var sk = document.createElement('style');
      sk.textContent = '#tabPustu [onclick^="pfOpenModal"],#tabPustu [onclick^="pfExportJSON"],#tabPustu [onclick^="pfShareJSON"],#tabPustu [onclick*="pfFileInput"]{display:none!important}';
      document.head.appendChild(sk);
      ['pfOpenModal', 'pfSaveForm', 'pfDeleteTL', 'pfImportJSON', 'pfExportJSON', 'pfShareJSON'].forEach(function (nama) {
        window[nama] = function () { alert('Tindak lanjut hanya diisi oleh petugas Pustu.'); };
      });
    }
    kunci(); suggestNoUrutRumah(); updateDashboard(); renderAllDataTabs();
  }

  // ---------- tampilan status & masuk ----------
  var bar;
  function status(s, teks) {
    if (!bar) return;
    var n = queue().length, u = J(lsGet('kr_user'), {});
    var t = s === 'kirim' ? 'Menyinkronkan...' : s === 'offline' ? 'Offline' : s === 'error' ? teks : 'Tersambung';
    bar.querySelector('span').textContent = (s === 'ok' && !n ? '🟢 ' : s === 'kirim' ? '🔄 ' : '🟠 ') + t +
      (n ? ' • ' + n + ' belum terkirim' : '') + (u.peran ? ' • ' + (u.peran === 'admin' ? 'Pemegang Program' : u.peran === 'pustu' ? 'Pustu ' + u.desa : u.posyandu) : '');
  }
  function buatBar() {
    var st = document.createElement('style');
    st.textContent = '#krBar{position:fixed;left:0;right:0;bottom:0;z-index:40;background:#fff;border-top:1px solid #cbd5e1;padding:6px 10px;font-size:12px;display:flex;gap:8px;align-items:center;justify-content:space-between}#krBar button{border:1px solid #cbd5e1;border-radius:8px;padding:3px 10px;font-weight:600}#krLogin{position:fixed;inset:0;z-index:1000;background:#0f172acc;display:flex;align-items:center;justify-content:center;padding:16px}#krLogin form{background:#fff;border-radius:16px;padding:20px;width:100%;max-width:340px}#krLogin input{width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:10px;margin:10px 0;text-transform:uppercase;text-align:center;letter-spacing:3px}#krLogin button{width:100%;background:#2dd4bf;color:#fff;font-weight:700;border-radius:10px;padding:10px}@media print{#krBar,#krLogin{display:none!important}}';
    document.head.appendChild(st);
    bar = document.createElement('div'); bar.id = 'krBar';
    bar.innerHTML = '<span></span><div style="display:flex;gap:6px"><button type="button">Sinkron</button><button type="button">Keluar</button></div>';
    document.body.appendChild(bar);
    var b = bar.querySelectorAll('button');
    b[0].onclick = sync;
    b[1].onclick = function () {
      var n = queue().length;
      if (!confirm(n ? 'MASIH ADA ' + n + ' DATA BELUM TERKIRIM dan akan HILANG jika keluar. Tetap keluar?' : 'Keluar dan hapus data dari HP ini?')) return;
      ['kr_kode', 'kr_rev', 'kr_queue', 'kr_user', TKEY, 'pustuPetugas', KEY].forEach(lsDel);
      setQueue([]); persist('[]'); writing.then(function () { location.reload(); });
    };
  }
  function login(pesan) {
    if (document.getElementById('krLogin')) return;
    var d = document.createElement('div'); d.id = 'krLogin';
    d.innerHTML = '<form><b>Masuk Aplikasi Kunjungan Rumah</b><p style="font-size:12px;margin-top:4px"></p><input maxlength="12" autocomplete="off" placeholder="KODE AKSES"><button>Masuk</button></form>';
    var p = d.querySelector('p'); p.textContent = pesan || 'Masukkan kode akses dari pemegang program.';
    d.querySelector('form').onsubmit = function (e) {
      e.preventDefault();
      var kode = d.querySelector('input').value.trim().toUpperCase();
      if (!kode) return;
      p.textContent = 'Memeriksa kode...';
      call({ kode: kode, since: 0, ops: [] }).then(function (res) {
        if (!res.ok) { p.textContent = res.error === 'KODE' ? 'Kode salah atau tidak aktif.' : 'Server bermasalah: ' + res.error; return; }
        var lama = J(lsGet('kr_user'), null), u = res.user;
        if (lama && (lama.peran !== u.peran || lama.desa !== u.desa || lama.posyandu !== u.posyandu)) {
          if (queue().length && !confirm('Ada data akun sebelumnya yang belum terkirim dan akan dihapus. Lanjutkan?')) return;
          setQueue([]); persist('[]'); lsDel(TKEY);
        }
        lsSet('kr_kode', kode); lsSet('kr_user', JSON.stringify(u)); lsSet('kr_rev', '0');
        writing.then(function () { location.reload(); });   // muat ulang agar wilayah terkunci sejak awal
      }).catch(function () { p.textContent = 'Tidak bisa terhubung. Periksa internet dan isi config.js.'; });
    };
    document.body.appendChild(d);
  }

  var mulaiAsli = window.onload;
  window.onload = function () {
    openDB().then(function () {
      if (lsGet('kr_kode')) batasiWilayah();
      if (mulaiAsli) mulaiAsli.call(window);
      pasangKunci();
      buatBar(); document.body.style.paddingBottom = '56px';
      if (!lsGet('kr_kode')) login(); else { status('ok'); sync(); }
      setInterval(function () { if (!document.hidden) sync(); }, 20000);
      window.addEventListener('online', sync);
      window.addEventListener('offline', function () { status('offline'); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  };
})();
