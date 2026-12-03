import express from 'express';
import session from 'express-session';
import dotenv from 'dotenv';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { pool, verificarSaludBD } from './database.js';


// 1. Importación de rutas

import indexRoutes from './routes/index.js';
import authRoutes from './routes/autentication.js';
import dashboardRoutes from './routes/dashboard.js';


// 2. Configuración inicial del servidor

dotenv.config();

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const parsedPort = Number(process.env.PORT);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 5000;

// Confidencialidad: Ocultar cabecera X-Powered-By para no exponer tecnología interna del servidor
app.disable('x-powered-by');

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Cabeceras mínimas de endurecimiento HTTP (protección contra MIME sniffing y clickjacking)
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
});


// 3. Configuración del motor de vistas EJS

// Usa join(__dirname, 'views') si views/ está dentro de src/, o join(__dirname, '..', 'views') si está en la raíz
app.set('views', join(__dirname, 'views'));
app.set('view engine', 'ejs');


// 4. MIDDLEWARES de sesión

if (!process.env.SESSION_SECRET && process.env.NODE_ENV === 'production') {
    console.warn('⚠️ Advertencia de seguridad: SESSION_SECRET no definido en .env en entorno de producción.');
}

app.use(session({
    name: 'mamaluz.sid',
    secret: process.env.SESSION_SECRET || 'secreto_mamaluz_2026',
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60 * 2
    }
}));


// 5. MIDDLEWARE global para las vistas EJS

app.use((req, res, next) => {
    if (req.session && req.session.usuario && typeof req.session.usuario === 'object') {
        const rolNormalizado = String(req.session.usuario.rol || '').trim().toLowerCase() === 'administrador'
            ? 'administrador'
            : 'cliente';
        req.session.usuario.rol = rolNormalizado;
        req.session.usuario.es_admin = rolNormalizado === 'administrador';
        res.locals.usuario = req.session.usuario;
    } else {
        res.locals.usuario = null;
    }

    res.locals.carrito = (req.session && Array.isArray(req.session.carrito)) ? req.session.carrito : [];
    next();
});


// 6. MIDDLEWARES para procesar datos

// Integridad y Disponibilidad: Limitar tamaño máximo de cuerpo para prevenir payloads abusivos o DoS
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(express.json({ limit: '200kb' }));


// 7. Archivos estáticos: CSS, Imágenes y recursos

// Usa join(__dirname, 'public') si public/ está dentro de src/, o join(__dirname, '..', 'public') si está en la raíz
app.use(express.static(join(__dirname, 'public'), {
    dotfiles: 'ignore',
    etag: true,
    maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0
}));


// Endpoint ligero de monitoreo de disponibilidad del servidor y conexión a MySQL
app.get('/health', async (req, res) => {
    const saludBD = await verificarSaludBD();
    const statusCode = saludBD.ok ? 200 : 503;
    res.status(statusCode).json({
        ok: saludBD.ok,
        servicio: 'Comida Típica de Mamá Luz',
        baseDatos: saludBD.ok ? 'conectada' : 'no_disponible'
    });
});


// 8. Registro de las rutas de la aplicación

app.use(indexRoutes);
app.use(authRoutes);
app.use(dashboardRoutes);


// 9. Manejo de errores y rutas no encontradas

app.use((err, req, res, next) => {
    // Manejo controlado de JSON malformado enviado en el cuerpo de la petición
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({ ok: false, mensaje: 'Formato JSON inválido en la solicitud.' });
    }

    console.error('Error no controlado en la aplicación:', err.message || err);
    if (res.headersSent) {
        return next(err);
    }

    const aceptaJson = req.xhr || String(req.headers.accept || '').includes('application/json');
    if (aceptaJson) {
        return res.status(500).json({ ok: false, mensaje: 'Ocurrió un error interno en el servidor.' });
    }
    res.status(500).send('Ocurrió un error interno en el servidor.');
});

app.use((req, res) => {
    res.status(404).send('Página no encontrada.');
});


// 10. Inicio del servidor y cierre controlado (Graceful Shutdown)

const server = app.listen(PORT, () => {
    console.log('¡Bienvenido al sistema de pedidos de Comida Típica de Mamá Luz!');
    console.log(`Servidor activo en el puerto ${PORT}`);
    console.log(`Dirección local: http://localhost:${PORT}`);
});

async function cerrarServidorGracefully(senal) {
    console.log(`\nRecibida señal ${senal}. Cerrando servidor HTTP y pool de MySQL de forma segura...`);
    server.close(async () => {
        try {
            await pool.end();
            console.log('✅ Conexiones MySQL cerradas correctamente.');
        } catch (err) {
            console.error('Error al cerrar pool MySQL:', err.message);
        }
        process.exit(0);
    });
}

process.on('SIGINT', () => cerrarServidorGracefully('SIGINT'));
process.on('SIGTERM', () => cerrarServidorGracefully('SIGTERM'));