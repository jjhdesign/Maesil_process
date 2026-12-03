import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// [임시] 몰드 화면에서 작가가 표시한 경첩(키) 위치를 tools/key_marks.json 에 저장한다. 개발 서버에서만 동작.
//   rev: 저장할 때마다 1 씩 오른다. 화면이 들고 있는 rev 가 서버와 다르면(다른 화면에서 저장했거나 초기화됨) 저장을 거절(409)해서
//   오래된 화면이 지워진 표시를 되살리지 못하게 한다. 초기화: POST /__marks?reset=1
const keyMarks = () => ({
  name: 'key-marks',
  configureServer(server) {
    const file = path.resolve('tools/key_marks.json');
    const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { rev: 0 }; } };
    let rev = read().rev || 0;
    const send = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    server.middlewares.use('/__marks', (req, res) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
        req.on('end', () => {
          try {
            if (new URL(req.url, 'http://x').searchParams.get('reset')) { rev += 1; fs.writeFileSync(file, JSON.stringify({ rev, pieces: {} })); return send(res, 200, { ok: true, rev }); }
            const d = JSON.parse(body);
            if ((d.rev || 0) !== rev) return send(res, 409, { ok: false, rev });
            rev += 1; d.rev = rev; fs.writeFileSync(file, JSON.stringify(d, null, 1));
            send(res, 200, { ok: true, rev });
          } catch { send(res, 400, { ok: false }); }
        });
      } else {
        send(res, 200, fs.existsSync(file) ? { ...read(), rev } : { rev, pieces: {} });
      }
    });
  },
});

export default defineConfig({ base: './', server: { host: true }, plugins: [keyMarks()], build: { rollupOptions: { input: { main: 'index.html', viewer: 'viewer.html' } } } });
