# 🎮 Game Release Tracker

> _Track upcoming and released games across all platforms_

## 🎯 Objetivo

Aplicación web para seguir los lanzamientos de videojuegos, consultando la API de RAWG y almacenando los datos localmente en una base de SQLite (WASM). Permite explorar títulos, filtrar por plataforma y fecha, y marcar favoritos ⭐ desde el navegador.

## 🏗️ Arquitectura

- 🖥️ **Servidor REST** en Node.js + Express que expone endpoints para listar, buscar y sincronizar juegos.
- 💾 **Base de datos** embebida con `sql.js` (SQLite compilado a WebAssembly), sin dependencias nativas ni proceso externo.
- ⏰ **Sincronización automática** programada con `node-cron` (diaria a las 6:00 AM) que consulta RAWG y actualiza el catálogo local.
- 🧠 **Caché en memoria** de 24h para las llamadas a la API externa, reduciendo el consumo de los 20.000 requests diarios.
- 🎨 **Frontend** estático (HTML/CSS/JS vanilla) con tema oscuro y almacenamiento de favoritos en `localStorage`.

## 🛠️ Tecnologías

| Capa        | Tecnología                              |
|-------------|-----------------------------------------|
| Runtime     | ⚡ Node.js                               |
| Framework   | 🚀 Express.js                            |
| Database    | 🗄️ sql.js (SQLite WASM)                 |
| Scheduler   | 📅 node-cron                             |
| HTTP Client | 🌐 node-fetch (v2)                       |
| Seguridad   | 🛡️ helmet, cors, express-rate-limit      |
| Config      | ⚙️ dotenv                                |
| Frontend    | 🖌️ HTML5, CSS3, JavaScript (vanilla)     |

## 🚀 Uso

```bash
npm install
npm run dev    # desarrollo (node --watch)
npm start      # producción
```

Servidor disponible en `http://localhost:3000` 🌍

## ⚙️ Variables de entorno

| Variable        | Descripción                             |
|-----------------|-----------------------------------------|
| `RAWG_API_KEY`  | 🔑 Clave de API de RAWG (requerida)      |
| `PORT`          | 🔌 Puerto del servidor (default: 3000)   |
| `DB_PATH`       | 📂 Ruta del archivo SQLite (default: `./data/games.db`) |

---

## 👤 Autor

**Moisés Martinez** — _2026_
