const OFFLINE_HTML = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#B91C1C" />
    <title>Sin conexión — Inventario</title>
    <style>
      body {
        margin: 0;
        min-height: 100dvh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: #0b0b0d;
        color: #f4f4f5;
        font-family: system-ui, -apple-system, sans-serif;
        text-align: center;
      }
      main {
        max-width: 360px;
        background: #161619;
        border: 1px solid #27272a;
        border-radius: 16px;
        padding: 24px;
      }
      h1 {
        margin: 0 0 10px;
        font-size: 18px;
        color: #f4f4f5;
      }
      p {
        margin: 0 0 18px;
        font-size: 14px;
        line-height: 1.5;
        color: #a1a1aa;
      }
      button {
        appearance: none;
        border: 0;
        border-radius: 12px;
        background: #dc2626;
        color: #ffffff;
        padding: 10px 18px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Sin conexión</h1>
      <p>Sin conexión a internet — verifica tu red para consultar el inventario</p>
      <button type="button" onclick="window.location.reload()">Reintentar</button>
    </main>
  </body>
</html>`

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event

  if (request.method !== 'GET') {
    return
  }

  let requestUrl
  try {
    requestUrl = new URL(request.url)
  } catch {
    return
  }

  if (requestUrl.origin !== self.location.origin) {
    return
  }

  if (request.mode !== 'navigate') {
    return
  }

  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(OFFLINE_HTML, {
          status: 503,
          statusText: 'Service Unavailable',
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        })
    )
  )
})
