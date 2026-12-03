import { Router } from "express";
import crypto from "crypto";
import { pool } from "../database.js";

const router = Router();
const SALT_ROUNDS = 10;

let bcryptModulo = null;
let bcryptCargado = false;

async function obtenerBcrypt() {
    if (bcryptCargado) return bcryptModulo;
    bcryptCargado = true;
    try {
        const mod = await import("bcrypt");
        bcryptModulo = mod && mod.default ? mod.default : mod;
    } catch (err) {
        try {
            const modJs = await import("bcryptjs");
            bcryptModulo = modJs && modJs.default ? modJs.default : modJs;
        } catch (errJs) {
            bcryptModulo = null;
        }
    }
    return bcryptModulo;
}

// Genera hash seguro usando bcrypt/bcryptjs o SHA-256 nativo como respaldo sin texto plano
async function generarHashContrasena(contrasenaPlana) {
    const bcryptLib = await obtenerBcrypt();
    if (bcryptLib && typeof bcryptLib.hash === "function") {
        return bcryptLib.hash(contrasenaPlana, SALT_ROUNDS);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(contrasenaPlana, salt, 64).toString('hex');
    return `scrypt$${salt}$${hash}`;
}

// Arreglo de respaldo en memoria para autenticación en el prototipo (con rol explícito y datos reales del cliente)
export const usuariosRegistrados = [
    { usuario: 'admin', contrasena: '12345', cedula: '1061693871', correo: 'admin@mamaluz.com', nombreCompleto: 'Martha Liliana Delgado Pisso', rol: 'administrador' },
    {
        usuario: 'cliente',
        contrasena: '1234',
        cedula: '000000',
        correo: 'cliente@correo.com',
        nombreCompleto: 'Cliente',
        telefono: '3227391583',
        ciudad: 'Popayán, Cauca',
        barrioVereda: 'centro',
        direccion: 'calle 4',
        rol: 'cliente'
    }
];

// Normaliza el rol para evitar escalamiento de privilegios y distinguir cliente vs administrador
function normalizarRolUsuario(rolValor, usuarioValor = '', correoValor = '') {
    const r = String(rolValor || '').trim().toLowerCase();
    const u = String(usuarioValor || '').trim().toLowerCase();
    const c = String(correoValor || '').trim().toLowerCase();

    if (['administrador', 'admin', 'superadmin', 'administradora'].includes(r)) {
        return 'administrador';
    }
    if (u === 'admin' || c === 'admin@mamaluz.com') {
        return 'administrador';
    }
    return 'cliente';
}

// Normaliza y valida modalidades permitidas en el sistema
function normalizarModalidad(modalidadValor) {
    const m = String(modalidadValor || '').trim().toUpperCase();
    return ['DOMICILIO', 'LLEVAR', 'MESA'].includes(m) ? m : 'DOMICILIO';
}

// Validación básica de formato de correo electrónico en servidor
function esCorreoValido(correo) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(correo || '').trim());
}

// Verifica contraseña soportando hashes bcrypt ($2a$/$2b$/$2y$), scrypt y claves heredadas del prototipo
async function verificarContrasena(contrasenaIngresada, contrasenaAlmacenada) {
    if (!contrasenaIngresada || !contrasenaAlmacenada) return false;
    const almacenada = String(contrasenaAlmacenada);
    if (/^\$2[aby]\$\d{2}\$/.test(almacenada)) {
        const bcryptLib = await obtenerBcrypt();
        if (bcryptLib && typeof bcryptLib.compare === "function") {
            return bcryptLib.compare(contrasenaIngresada, almacenada);
        }
        return false;
    }
    if (almacenada.startsWith('scrypt$')) {
        const [, salt, hashOriginal] = almacenada.split('$');
        if (!salt || !hashOriginal) return false;
        const hashCalculado = crypto.scryptSync(contrasenaIngresada, salt, 64).toString('hex');
        return crypto.timingSafeEqual(Buffer.from(hashOriginal, 'hex'), Buffer.from(hashCalculado, 'hex'));
    }
    return contrasenaIngresada === almacenada;
}

// Helper para detectar si la petición espera JSON (fetch) o redirección HTML
function esperaRespuestaJson(req) {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    const accept = String(req.headers['accept'] || '').toLowerCase();
    return req.xhr || contentType.includes('application/json') || accept.includes('application/json');
}

// Helper para iniciar sesión regenerando el identificador de sesión (protección contra fijación de sesión)
function establecerSesionSegura(req, usuarioDatos, callback) {
    const carritoActual = Array.isArray(req.session?.carrito) ? req.session.carrito : [];
    req.session.regenerate((err) => {
        if (err) {
            console.error("[Auth] Advertencia al regenerar sesión:", err.message);
        }
        req.session.usuario = usuarioDatos;
        req.session.carrito = carritoActual;
        req.session.save(callback);
    });
}

// Middleware de autenticación y verificación de propiedad para rutas de cuenta de cliente
function requiereSesionCliente(req, res, next) {
    if (!req.session || !req.session.usuario) {
        if (esperaRespuestaJson(req)) {
            return res.status(401).json({ ok: false, mensaje: 'Debes iniciar sesión para continuar.' });
        }
        return res.redirect('/login');
    }

    // Garantizar que el rol en sesión nunca escale privilegios por manipulación del cliente
    const rolVerificado = normalizarRolUsuario(
        req.session.usuario.rol,
        req.session.usuario.usuario,
        req.session.usuario.correo
    );
    req.session.usuario.rol = rolVerificado;
    req.session.usuario.es_admin = rolVerificado === 'administrador';
    next();
}

// Ruta GET para renderizar la vista del formulario de login
router.get('/login', (req, res) => {
    if (req.session && req.session.usuario) {
        const esAdmin = normalizarRolUsuario(
            req.session.usuario.rol,
            req.session.usuario.usuario,
            req.session.usuario.correo
        ) === 'administrador';
        return res.redirect(esAdmin ? '/dashboard' : '/menu');
    }

    res.render('login', { 
        etiqueta: 'Iniciar Sesión - Comida Típica de Mamá Luz',
        title: 'Iniciar Sesión - Comida Típica de Mamá Luz | Comida de Páramo, Tradición y Fogón',
        mensaje: null,
        pagina: 'login'
    });
});

// Función interna para validar la autenticación de usuarios (MySQL + respaldo en memoria, sin imprimir contraseñas en consola)
const autenticarUsuario = async (req, res) => {
    try {
        const body = req.body || {};
        const inputUsuario = body.usuario || body.correo || body.cedula || body.username;
        const inputContrasena = body.contrasena || body.password || body.clave;

        if (!inputUsuario || !inputContrasena) {
            if (esperaRespuestaJson(req)) {
                return res.status(400).json({ ok: false, mensaje: 'Por favor ingresa usuario y contraseña.' });
            }
            return res.status(400).render('login', {
                etiqueta: 'Iniciar Sesión - Comida Típica de Mamá Luz',
                title: 'Iniciar Sesión - Comida Típica de Mamá Luz | Comida de Páramo, Tradición y Fogón',
                mensaje: 'Por favor ingresa usuario y contraseña.',
                pagina: 'login'
            });
        }

        const usuarioLimpio = String(inputUsuario).trim().slice(0, 120);
        const correoBusqueda = usuarioLimpio.toLowerCase();
        const contrasenaLimpia = String(inputContrasena).trim();

        let usuarioValido = null;

        // 1. Buscar primero en MySQL (tabla clientes) mediante consulta parametrizada
        try {
            let filas = [];
            try {
                [filas] = await pool.query(
                    `SELECT id_cliente, nombre, telefono, ciudad, barrio_vereda, direccion, referencia,
                            correo, password_hash, rol, foto_url, modalidad_preferida, notas,
                            notif_correo, notif_whatsapp, autocompletar_pedido, modo_oscuro
                     FROM clientes
                     WHERE LOWER(correo) = ? OR LOWER(nombre) = ?
                     LIMIT 1`,
                    [correoBusqueda, correoBusqueda]
                );
            } catch (errCol) {
                if (errCol && errCol.code === 'ER_BAD_FIELD_ERROR') {
                    [filas] = await pool.query(
                        `SELECT id_cliente, nombre, telefono, direccion, correo, password_hash, rol
                         FROM clientes
                         WHERE LOWER(correo) = ? OR LOWER(nombre) = ?
                         LIMIT 1`,
                        [correoBusqueda, correoBusqueda]
                    );
                } else {
                    throw errCol;
                }
            }

            if (filas.length > 0) {
                const usuarioBD = filas[0];
                const coincideBD = await verificarContrasena(contrasenaLimpia, usuarioBD.password_hash);
                if (coincideBD) {
                    const rolAsignado = normalizarRolUsuario(usuarioBD.rol, usuarioBD.nombre, usuarioBD.correo);
                    usuarioValido = {
                        id_cliente: usuarioBD.id_cliente,
                        usuario: usuarioBD.correo || usuarioBD.nombre,
                        correo: usuarioBD.correo || null,
                        nombre: usuarioBD.nombre,
                        nombreCompleto: usuarioBD.nombre,
                        telefono: usuarioBD.telefono || '',
                        ciudad: usuarioBD.ciudad || 'Popayán, Cauca',
                        barrioPredeterminado: usuarioBD.barrio_vereda || '',
                        barrioVereda: usuarioBD.barrio_vereda || '',
                        direccion: usuarioBD.direccion || '',
                        direccionPredeterminada: usuarioBD.direccion || '',
                        referenciaPredeterminada: usuarioBD.referencia || '',
                        referencia: usuarioBD.referencia || '',
                        fotoUrl: usuarioBD.foto_url || '',
                        modalidadPreferida: normalizarModalidad(usuarioBD.modalidad_preferida),
                        notas: usuarioBD.notas || '',
                        config: {
                            notifCorreo: usuarioBD.notif_correo !== undefined ? Boolean(usuarioBD.notif_correo) : true,
                            notifWhatsapp: usuarioBD.notif_whatsapp !== undefined ? Boolean(usuarioBD.notif_whatsapp) : true,
                            autocompletarPedido: usuarioBD.autocompletar_pedido !== undefined ? Boolean(usuarioBD.autocompletar_pedido) : true,
                            modoOscuro: usuarioBD.modo_oscuro !== undefined ? Boolean(usuarioBD.modo_oscuro) : false
                        },
                        rol: rolAsignado,
                        es_admin: rolAsignado === 'administrador'
                    };
                }
            }
        } catch (errBD) {
            console.error("[Auth] Advertencia al consultar login en MySQL:", errBD.message);
        }

        // 2. Respaldo en arreglo en memoria si no hubo coincidencia en BD
        if (!usuarioValido) {
            for (const u of usuariosRegistrados) {
                const coincideId =
                    (u.usuario && u.usuario.toLowerCase() === correoBusqueda) ||
                    (u.correo && u.correo.toLowerCase() === correoBusqueda) ||
                    (u.cedula && u.cedula === usuarioLimpio) ||
                    (u.numeroDocumento && u.numeroDocumento === usuarioLimpio);

                if (coincideId && await verificarContrasena(contrasenaLimpia, u.contrasena)) {
                    const rolAsignado = normalizarRolUsuario(u.rol, u.usuario, u.correo);
                    const { contrasena, ...datosSinClave } = u;
                    usuarioValido = {
                        ...datosSinClave,
                        nombre: u.nombre || u.nombreCompleto || u.usuario,
                        nombreCompleto: u.nombreCompleto || u.nombre || u.usuario,
                        ciudad: u.ciudad || 'Popayán, Cauca',
                        barrioPredeterminado: u.barrioVereda || '',
                        direccionPredeterminada: u.direccion || '',
                        modalidadPreferida: 'DOMICILIO',
                        config: { notifCorreo: true, notifWhatsapp: true, autocompletarPedido: true, modoOscuro: false },
                        rol: rolAsignado,
                        es_admin: rolAsignado === 'administrador'
                    };
                    break;
                }
            }
        }

        // Validación y redirección según rol real
        if (usuarioValido) {
            const destino = usuarioValido.rol === 'administrador' ? '/dashboard' : '/menu';

            return establecerSesionSegura(req, usuarioValido, () => {
                if (esperaRespuestaJson(req)) {
                    return res.json({ ok: true, rol: usuarioValido.rol, redirect: destino });
                }
                res.redirect(destino);
            });
        } else {
            if (esperaRespuestaJson(req)) {
                return res.status(401).json({ ok: false, mensaje: 'Usuario, correo o contraseña incorrectos.' });
            }

            return res.status(401).render('login', {
                etiqueta: 'Iniciar Sesión - Comida Típica de Mamá Luz',
                title: 'Iniciar Sesión - Comida Típica de Mamá Luz | Comida de Páramo, Tradición y Fogón',
                mensaje: 'Usuario, correo o contraseña incorrectos',
                pagina: 'login'
            });
        }
    } catch (error) {
        console.error("[Auth] Error inesperado en autenticación:", error.message);
        if (esperaRespuestaJson(req)) {
            return res.status(500).json({ ok: false, mensaje: 'Error temporal al iniciar sesión.' });
        }
        return res.status(500).render('login', {
            etiqueta: 'Iniciar Sesión - Comida Típica de Mamá Luz',
            title: 'Iniciar Sesión - Comida Típica de Mamá Luz | Comida de Páramo, Tradición y Fogón',
            mensaje: 'Error temporal al iniciar sesión. Intenta nuevamente.',
            pagina: 'login'
        });
    }
};

// Rutas POST para procesar el login (compatibles con /login y /api/login)
router.post('/login', autenticarUsuario);
router.post('/api/login', autenticarUsuario);

// 3. Boton "crear usuario"
router.get('/registro', (req, res) => {
    if (req.session && req.session.usuario) {
        return res.redirect('/menu');
    }

    res.render('registro', { 
        etiqueta: 'Registro de Usuario - Comida Típica de Mamá Luz',
        title: 'Registro de Cliente / Usuario - Comida Típica de Mamá Luz',
        error: null, 
        pagina: 'registro' 
    });
});

// Ruta POST para procesar el registro de usuario, guardarlo en MySQL (tabla clientes) y en sesión
router.post('/registro', async (req, res) => {
    try {
        const body = req.body || {};
        const { 
            tipoDocumento, 
            numeroDocumento, 
            telefono, 
            ciudad,
            direccion, 
            barrioVereda, 
            referencia, 
            mapsFrecuente,
            primerNombre,
            segundoNombre,
            primerApellido,
            segundoApellido,
            fechaNacimiento,
            modalidadPreferida,
            preferenciasAlimentarias,
            correo,
            contrasena,
            password,
            nombre
        } = body;

        const nombreCompleto = ([primerNombre, segundoNombre, primerApellido, segundoApellido]
            .map(parte => (parte ? String(parte).trim() : ''))
            .filter(Boolean)
            .join(' ') || (nombre ? String(nombre).trim() : '') || (correo ? String(correo).trim() : 'Cliente Web')).slice(0, 100);

        const telefonoLimpio = telefono ? String(telefono).trim().slice(0, 20) : '';
        const ciudadLimpia = (ciudad ? String(ciudad).trim() : 'Popayán, Cauca').slice(0, 80);
        const barrioLimpio = barrioVereda ? String(barrioVereda).trim().slice(0, 80) : '';
        const direccionBase = (direccion ? String(direccion).trim() : 'Popayán, Cauca').slice(0, 150);
        const referenciaLimpia = referencia ? String(referencia).trim().slice(0, 150) : '';
        const modalidadLimpia = normalizarModalidad(modalidadPreferida);
        const notasLimpia = preferenciasAlimentarias ? String(preferenciasAlimentarias).trim().slice(0, 500) : '';

        const correoLimpio = correo ? String(correo).trim().toLowerCase().slice(0, 120) : null;
        const contrasenaCruda = contrasena || password;
        const contrasenaLimpia = contrasenaCruda ? String(contrasenaCruda).trim() : null;

        if (!correoLimpio || !esCorreoValido(correoLimpio) || !contrasenaLimpia || contrasenaLimpia.length < 4) {
            return res.status(400).render('registro', {
                etiqueta: 'Registro de Usuario - Comida Típica de Mamá Luz',
                title: 'Registro de Cliente / Usuario - Comida Típica de Mamá Luz',
                error: 'Ingresa un correo electrónico válido y una contraseña de al menos 4 caracteres.',
                pagina: 'registro'
            });
        }

        // Verificar si el correo ya existe en MySQL para evitar cuentas duplicadas
        const [existentes] = await pool.query(
            'SELECT id_cliente FROM clientes WHERE LOWER(correo) = ? LIMIT 1',
            [correoLimpio]
        );

        if (existentes.length > 0) {
            return res.status(409).render('registro', {
                etiqueta: 'Registro de Usuario - Comida Típica de Mamá Luz',
                title: 'Registro de Cliente / Usuario - Comida Típica de Mamá Luz',
                error: 'Este correo electrónico ya está registrado. Inicia sesión o usa otro correo.',
                pagina: 'registro'
            });
        }

        // Cifrado unidireccional (hash) de la contraseña sin almacenar texto plano
        const passwordHash = await generarHashContrasena(contrasenaLimpia);

        // Confidencialidad: Todo registro público recibe estrictamente rol 'cliente' (ignora body.rol)
        const rolAsignado = 'cliente';

        // Guardar en la tabla clientes de MySQL (compatible con esquema extendido y esquema básico)
        let resultadoBD;
        try {
            [resultadoBD] = await pool.query(
                `INSERT INTO clientes (nombre, telefono, ciudad, barrio_vereda, direccion, referencia, correo, password_hash, rol, modalidad_preferida, notas)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [nombreCompleto, telefonoLimpio, ciudadLimpia, barrioLimpio || null, direccionBase, referenciaLimpia || null, correoLimpio, passwordHash, rolAsignado, modalidadLimpia, notasLimpia || null]
            );
        } catch (errColumna) {
            if (errColumna && errColumna.code === 'ER_BAD_FIELD_ERROR') {
                try {
                    [resultadoBD] = await pool.query(
                        'INSERT INTO clientes (nombre, telefono, direccion, correo, password_hash, rol) VALUES (?, ?, ?, ?, ?, ?)',
                        [nombreCompleto, telefonoLimpio, direccionBase, correoLimpio, passwordHash, rolAsignado]
                    );
                } catch (errSecundario) {
                    [resultadoBD] = await pool.query(
                        'INSERT INTO clientes (nombre, telefono, direccion) VALUES (?, ?, ?)',
                        [nombreCompleto, telefonoLimpio, direccionBase]
                    );
                }
            } else {
                throw errColumna;
            }
        }

        const nuevoIdCliente = resultadoBD.insertId;

        // Registrar notificación inicial de bienvenida en MySQL si existe la tabla
        await pool.query(
            `INSERT INTO notificaciones (id_cliente, tipo, texto, enlace, leida)
             VALUES (?, '¡Bienvenido a Mamá Luz!', ?, '/perfil', 0)`,
            [nuevoIdCliente, `Hola ${nombreCompleto}, gracias por registrarte. Disfruta de la verdadera comida de páramo.`]
        ).catch(() => {});

        // Estructura completa del objeto usuario con rol 'cliente' (sin contraseña en claro)
        const nuevoUsuario = {
            id_cliente: nuevoIdCliente,
            usuario: correoLimpio || nombreCompleto,
            tipoDocumento: tipoDocumento || '',
            numeroDocumento: numeroDocumento || '',
            telefono: telefonoLimpio,
            ciudad: ciudadLimpia,
            direccion: direccionBase,
            direccionPredeterminada: direccionBase,
            barrioPredeterminado: barrioLimpio,
            barrioVereda: barrioLimpio,
            referenciaPredeterminada: referenciaLimpia,
            referencia: referenciaLimpia,
            mapsPredeterminado: mapsFrecuente ? String(mapsFrecuente).trim() : '',
            primerNombre: primerNombre || '',
            segundoNombre: segundoNombre || '',
            primerApellido: primerApellido || '',
            segundoApellido: segundoApellido || '',
            fechaNacimiento: fechaNacimiento || '',
            correo: correoLimpio,
            nombre: nombreCompleto,
            nombreCompleto,
            modalidadPreferida: modalidadLimpia,
            notas: notasLimpia,
            config: { notifCorreo: true, notifWhatsapp: true, autocompletarPedido: true, modoOscuro: false },
            rol: rolAsignado,
            es_admin: false
        };

        usuariosRegistrados.push({
            ...nuevoUsuario,
            cedula: numeroDocumento || '',
            contrasena: passwordHash
        });

        return establecerSesionSegura(req, nuevoUsuario, () => {
            res.redirect('/menu');
        });
    } catch (error) {
        console.error("[Auth] Error al registrar cliente en MySQL:", error.message);
        res.status(500).render('registro', {
            etiqueta: 'Registro de Usuario - Comida Típica de Mamá Luz',
            title: 'Registro de Cliente / Usuario - Comida Típica de Mamá Luz',
            error: 'No se pudo completar el registro en la base de datos. Intenta nuevamente.',
            pagina: 'registro'
        });
    }
});

// 4. Enlace para "restablecer contrasena"
router.get('/recuperar-password', (req, res) => {
    res.send("Vista o Lógica para enviar el correo de recuperación de contraseña de Comida Típica de Mamá Luz - Comida de Páramo, Tradición y Fogón");
});

// 5. Enlace para "recordar usuario"
router.get('/recordar-usuario', (req, res) => {
    res.send("Vista o Lógica para recordar el nombre del usuario registrado en Comida Típica de Mamá Luz");
});

// --- Módulos funcionales para el menú desplegable "Mi Cuenta" ---

// 1. Mi Perfil
router.get('/perfil', requiereSesionCliente, (req, res) => {
    res.render('perfil', {
        etiqueta: 'Mi Perfil - Comida Típica de Mamá Luz',
        title: 'Mi Perfil - Comida Típica de Mamá Luz',
        usuario: req.session.usuario,
        mensaje: req.query.exito ? '¡Datos actualizados con éxito!' : null,
        pagina: 'perfil'
    });
});

router.post('/actualizar-perfil', requiereSesionCliente, async (req, res) => {
    try {
        const body = req.body || {};
        const {
            nombreCompleto,
            correo,
            telefono,
            ciudad,
            barrioVereda,
            direccion,
            referencia,
            fotoUrl,
            modalidadPreferida,
            notas
        } = body;

        // Confidencialidad e Integridad:
        // Nunca tomar id_cliente ni rol desde req.body (evita suplantación y escalamiento de privilegios)
        const idClienteSesion = req.session.usuario.id_cliente || null;
        const correoAnterior = String(req.session.usuario.correo || '').trim().toLowerCase();
        const rolActual = normalizarRolUsuario(
            req.session.usuario.rol,
            req.session.usuario.usuario,
            req.session.usuario.correo
        );
        req.session.usuario.rol = rolActual;
        req.session.usuario.es_admin = rolActual === 'administrador';

        if (nombreCompleto !== undefined && String(nombreCompleto).trim()) {
            const nombreSanitizado = String(nombreCompleto).trim().slice(0, 100);
            req.session.usuario.nombreCompleto = nombreSanitizado;
            req.session.usuario.nombre = nombreSanitizado;
        }
        if (correo !== undefined && String(correo).trim()) {
            const correoSanitizado = String(correo).trim().toLowerCase().slice(0, 120);
            if (!esCorreoValido(correoSanitizado)) {
                if (esperaRespuestaJson(req)) {
                    return res.status(400).json({ ok: false, mensaje: 'El correo electrónico ingresado no es válido.' });
                }
                return res.redirect('/perfil');
            }
            req.session.usuario.correo = correoSanitizado;
            req.session.usuario.usuario = correoSanitizado;
        }
        if (telefono !== undefined) {
            req.session.usuario.telefono = String(telefono).trim().slice(0, 20);
        }
        if (ciudad !== undefined) {
            req.session.usuario.ciudad = String(ciudad).trim().slice(0, 80) || 'Popayán, Cauca';
        }
        if (direccion !== undefined) {
            const dirSanitizada = String(direccion).trim().slice(0, 150);
            req.session.usuario.direccionPredeterminada = dirSanitizada;
            req.session.usuario.direccion = dirSanitizada;
        }
        if (barrioVereda !== undefined) {
            const barrioSanitizado = String(barrioVereda).trim().slice(0, 80);
            req.session.usuario.barrioPredeterminado = barrioSanitizado;
            req.session.usuario.barrioVereda = barrioSanitizado;
        }
        if (referencia !== undefined) {
            const refSanitizada = String(referencia).trim().slice(0, 150);
            req.session.usuario.referenciaPredeterminada = refSanitizada;
            req.session.usuario.referencia = refSanitizada;
        }
        if (fotoUrl !== undefined) {
            req.session.usuario.fotoUrl = String(fotoUrl).trim().slice(0, 500);
        }
        if (modalidadPreferida !== undefined) {
            req.session.usuario.modalidadPreferida = normalizarModalidad(modalidadPreferida);
        }
        if (notas !== undefined) {
            req.session.usuario.notas = String(notas).trim().slice(0, 500);
        }

        // Sincronizar cambios en MySQL usando únicamente el id_cliente de la sesión autenticada
        if (idClienteSesion) {
            try {
                await pool.query(
                    `UPDATE clientes
                     SET nombre = ?, telefono = ?, ciudad = ?, barrio_vereda = ?,
                         direccion = ?, referencia = ?, correo = ?, foto_url = ?,
                         modalidad_preferida = ?, notas = ?
                     WHERE id_cliente = ?`,
                    [
                        req.session.usuario.nombreCompleto,
                        req.session.usuario.telefono,
                        req.session.usuario.ciudad || 'Popayán, Cauca',
                        req.session.usuario.barrioVereda || null,
                        req.session.usuario.direccion,
                        req.session.usuario.referencia || null,
                        req.session.usuario.correo,
                        req.session.usuario.fotoUrl || null,
                        req.session.usuario.modalidadPreferida || 'DOMICILIO',
                        req.session.usuario.notas || null,
                        idClienteSesion
                    ]
                );
            } catch (errUpdate) {
                if (errUpdate && errUpdate.code === 'ER_BAD_FIELD_ERROR') {
                    await pool.query(
                        'UPDATE clientes SET nombre = ?, telefono = ?, direccion = ?, correo = ? WHERE id_cliente = ?',
                        [
                            req.session.usuario.nombreCompleto,
                            req.session.usuario.telefono,
                            req.session.usuario.direccion,
                            req.session.usuario.correo,
                            idClienteSesion
                        ]
                    ).catch(() => {});
                } else {
                    console.error("[Perfil] Error al sincronizar perfil en MySQL:", errUpdate.message);
                }
            }
        }

        // Sincronizar también el respaldo en memoria para cuentas de prueba sin reiniciar sesión
        const idxMemoria = usuariosRegistrados.findIndex(
            (u) => (u.correo && u.correo.toLowerCase() === correoAnterior) ||
                   (u.usuario && u.usuario.toLowerCase() === correoAnterior)
        );
        if (idxMemoria !== -1) {
            usuariosRegistrados[idxMemoria] = {
                ...usuariosRegistrados[idxMemoria],
                nombre: req.session.usuario.nombreCompleto,
                nombreCompleto: req.session.usuario.nombreCompleto,
                correo: req.session.usuario.correo,
                telefono: req.session.usuario.telefono,
                ciudad: req.session.usuario.ciudad,
                barrioVereda: req.session.usuario.barrioVereda,
                direccion: req.session.usuario.direccion,
                referencia: req.session.usuario.referencia,
                fotoUrl: req.session.usuario.fotoUrl,
                modalidadPreferida: req.session.usuario.modalidadPreferida,
                notas: req.session.usuario.notas
            };
        }

        return req.session.save(() => {
            if (esperaRespuestaJson(req)) {
                return res.json({ ok: true, mensaje: '¡Datos actualizados con éxito!' });
            }
            res.redirect('/perfil?exito=true');
        });
    } catch (error) {
        console.error("[Perfil] Error inesperado al actualizar perfil:", error.message);
        if (esperaRespuestaJson(req)) {
            return res.status(500).json({ ok: false, mensaje: 'Error interno al actualizar el perfil.' });
        }
        return res.status(500).redirect('/perfil');
    }
});

// 2. Configuraciones (Soporta /configuraciones y /configuracion)
const renderConfiguraciones = (req, res) => {
    if (!req.session.usuario.config) {
        req.session.usuario.config = { notifCorreo: true, notifWhatsapp: true, autocompletarPedido: true, modoOscuro: false };
    }
    
    const datosRender = {
        etiqueta: 'Configuraciones - Comida Típica de Mamá Luz',
        title: 'Configuraciones - Comida Típica de Mamá Luz',
        usuario: req.session.usuario,
        config: req.session.usuario.config,
        mensaje: req.query.guardado ? 'Preferencias guardadas correctamente.' : null,
        pagina: 'configuraciones'
    };

    res.render('configuraciones', datosRender, (err, html) => {
        if (err) {
            return res.render('configuracion', datosRender);
        }
        res.send(html);
    });
};

router.get('/configuraciones', requiereSesionCliente, renderConfiguraciones);
router.get('/configuracion', requiereSesionCliente, renderConfiguraciones);

router.post('/guardar-configuracion', requiereSesionCliente, async (req, res) => {
    const body = req.body || {};
    const esJson = esperaRespuestaJson(req);

    const nuevaConfig = {
        notifCorreo: esJson ? Boolean(body.notifCorreo) : body.notifCorreo === 'on',
        notifWhatsapp: esJson ? Boolean(body.notifWhatsapp) : body.notifWhatsapp === 'on',
        autocompletarPedido: esJson ? (body.autocompletarPedido !== false) : body.autocompletarPedido === 'on',
        modoOscuro: esJson ? Boolean(body.modoOscuro) : body.modoOscuro === 'on'
    };

    req.session.usuario.config = nuevaConfig;

    if (req.session.usuario.id_cliente) {
        await pool.query(
            `UPDATE clientes
             SET notif_correo = ?, notif_whatsapp = ?, autocompletar_pedido = ?, modo_oscuro = ?
             WHERE id_cliente = ?`,
            [
                nuevaConfig.notifCorreo ? 1 : 0,
                nuevaConfig.notifWhatsapp ? 1 : 0,
                nuevaConfig.autocompletarPedido ? 1 : 0,
                nuevaConfig.modoOscuro ? 1 : 0,
                req.session.usuario.id_cliente
            ]
        ).catch(() => {});
    }

    return req.session.save(() => {
        if (esJson) {
            return res.json({ ok: true, mensaje: '¡Preferencias guardadas correctamente!', config: nuevaConfig });
        }
        res.redirect('/configuraciones?guardado=true');
    });
});

// 3. Mis Platos Favoritos
router.get('/favoritos', requiereSesionCliente, async (req, res) => {
    let productosCatalogo = [];
    let favoritosUsuario = req.session.usuario.favoritos || [];

    try {
        const [filasProductos] = await pool.query(
            `SELECT p.id_productos, p.nombre, p.precio_venta AS precio, p.imagen, c.nombre AS categoria
             FROM productos p
             LEFT JOIN categoria c ON p.id_categoria = c.id_categoria
             ORDER BY p.id_categoria ASC, p.id_productos ASC`
        );
        productosCatalogo = filasProductos;

        if (req.session.usuario.id_cliente) {
            const [filasFav] = await pool.query(
                `SELECT p.id_productos, p.nombre, p.precio_venta AS precio, p.imagen, c.nombre AS categoria
                 FROM favoritos_cliente fc
                 JOIN productos p ON fc.id_productos = p.id_productos
                 LEFT JOIN categoria c ON p.id_categoria = c.id_categoria
                 WHERE fc.id_cliente = ?
                 ORDER BY fc.fecha_agregado DESC`,
                [req.session.usuario.id_cliente]
            );
            if (filasFav.length > 0) {
                favoritosUsuario = filasFav;
                req.session.usuario.favoritos = filasFav;
            }
        }
    } catch (errFav) {
        // Usar respaldo de sesión si la tabla aún no ha sido creada
    }

    res.render('favoritos', {
        etiqueta: 'Mis Platos Favoritos - Comida Típica de Mamá Luz',
        title: 'Mis Platos Favoritos - Comida Típica de Mamá Luz',
        usuario: req.session.usuario,
        productos: productosCatalogo,
        favoritos: favoritosUsuario,
        pagina: 'favoritos'
    });
});

router.post('/favoritos/sincronizar', requiereSesionCliente, async (req, res) => {
    const lista = Array.isArray(req.body?.favoritos) ? req.body.favoritos : [];
    req.session.usuario.favoritos = lista;

    if (req.session.usuario.id_cliente) {
        try {
            await pool.query('DELETE FROM favoritos_cliente WHERE id_cliente = ?', [req.session.usuario.id_cliente]);
            for (const item of lista) {
                const idProd = Number(item?.id_productos || 0);
                if (Number.isInteger(idProd) && idProd > 0) {
                    await pool.query(
                        'INSERT IGNORE INTO favoritos_cliente (id_cliente, id_productos) VALUES (?, ?)',
                        [req.session.usuario.id_cliente, idProd]
                    );
                }
            }
        } catch (e) {
            // Ignorar si no existe la tabla
        }
    }

    req.session.save(() => res.json({ ok: true }));
});

// 4. Promociones Exclusivas
router.get('/promociones', requiereSesionCliente, async (req, res) => {
    let promocionesActivas = [
        { titulo: "¡15% de Descuento en Caldos Paramunos!", descripcion: "Válido todos los fines de semana en pedidos superiores a $30,000.", codigo: "PARAMO15", tipo: "PORCENTAJE", valor: 15, minimo: 30000 },
        { titulo: "Combo Familiar con Envío Gratis", descripcion: "Pide el Combo Familiar del Fogón y el domicilio en Popayán es totalmente gratis.", codigo: "FOGONGRATIS", tipo: "ENVIO_GRATIS", valor: 0, minimo: 0 }
    ];

    try {
        const [filasPromos] = await pool.query(
            'SELECT titulo, descripcion, codigo, tipo, valor, minimo_compra AS minimo FROM promociones WHERE activa = 1'
        );
        if (filasPromos.length > 0) {
            promocionesActivas = filasPromos;
        }
    } catch (e) {
        // Usar respaldo por defecto
    }

    res.render('promociones', {
        etiqueta: 'Promociones Exclusivas - Comida Típica de Mamá Luz',
        title: 'Promociones Exclusivas - Comida Típica de Mamá Luz',
        usuario: req.session.usuario,
        promociones: promocionesActivas,
        pagina: 'promociones'
    });
});

// 5. Búsquedas Guardadas (Soporta /busquedas y /busquedas-guardadas)
const renderBusquedas = async (req, res) => {
    let busquedasUsuario = req.session.usuario.busquedas || [];

    if (req.session.usuario.id_cliente) {
        try {
            const [filasBusq] = await pool.query(
                'SELECT termino FROM busquedas_guardadas WHERE id_cliente = ? ORDER BY fecha_guardado DESC',
                [req.session.usuario.id_cliente]
            );
            if (filasBusq.length > 0) {
                busquedasUsuario = filasBusq.map(f => f.termino);
                req.session.usuario.busquedas = busquedasUsuario;
            }
        } catch (e) {
            // Ignorar si no existe la tabla
        }
    }

    const datosRender = {
        etiqueta: 'Búsquedas Guardadas - Comida Típica de Mamá Luz',
        title: 'Búsquedas Guardadas - Comida Típica de Mamá Luz',
        usuario: req.session.usuario,
        busquedas: busquedasUsuario,
        pagina: 'busquedas'
    };

    res.render('busquedas', datosRender, (err, html) => {
        if (err) {
            return res.render('busquedas_guardadas', datosRender);
        }
        res.send(html);
    });
};

router.get('/busquedas', requiereSesionCliente, renderBusquedas);
router.get('/busquedas-guardadas', requiereSesionCliente, renderBusquedas);

router.post('/busquedas/sincronizar', requiereSesionCliente, async (req, res) => {
    const lista = Array.isArray(req.body?.busquedas) ? req.body.busquedas : [];
    req.session.usuario.busquedas = lista;

    if (req.session.usuario.id_cliente) {
        try {
            await pool.query('DELETE FROM busquedas_guardadas WHERE id_cliente = ?', [req.session.usuario.id_cliente]);
            for (const termino of lista) {
                const terminoLimpio = termino ? String(termino).trim().slice(0, 100) : '';
                if (terminoLimpio) {
                    await pool.query(
                        'INSERT IGNORE INTO busquedas_guardadas (id_cliente, termino) VALUES (?, ?)',
                        [req.session.usuario.id_cliente, terminoLimpio]
                    );
                }
            }
        } catch (e) {
            // Ignorar si no existe la tabla
        }
    }

    req.session.save(() => res.json({ ok: true }));
});

// 6. Centro de Notificaciones (alineado con 'notificaciones' y respaldo a 'notificaiones')
router.get('/notificaciones', requiereSesionCliente, async (req, res) => {
    let notificacionesUsuario = [];

    if (req.session.usuario.id_cliente) {
        try {
            const [filasNotif] = await pool.query(
                `SELECT tipo, texto, enlace, leida, DATE_FORMAT(fecha, '%d/%m/%Y %H:%i') AS fecha
                 FROM notificaciones
                 WHERE id_cliente = ?
                 ORDER BY fecha DESC`,
                [req.session.usuario.id_cliente]
            );
            notificacionesUsuario = filasNotif;
        } catch (e) {
            // Ignorar si no existe la tabla
        }
    }

    const datosRender = {
        etiqueta: 'Centro de Notificaciones - Comida Típica de Mamá Luz',
        title: 'Centro de Notificaciones - Comida Típica de Mamá Luz',
        usuario: req.session.usuario,
        notificaciones: notificacionesUsuario,
        pagina: 'notificaciones'
    };
    res.render('notificaciones', datosRender, (err, html) => {
        if (err) {
            return res.render('notificaiones', datosRender);
        }
        res.send(html);
    });
});

router.post('/notificaciones/sincronizar', requiereSesionCliente, async (req, res) => {
    const lista = Array.isArray(req.body?.notificaciones) ? req.body.notificaciones : [];

    if (req.session.usuario.id_cliente) {
        try {
            await pool.query('DELETE FROM notificaciones WHERE id_cliente = ?', [req.session.usuario.id_cliente]);
            for (const n of lista) {
                await pool.query(
                    'INSERT INTO notificaciones (id_cliente, tipo, texto, enlace, leida) VALUES (?, ?, ?, ?, ?)',
                    [
                        req.session.usuario.id_cliente,
                        String(n.tipo || 'Notificación').trim().slice(0, 80),
                        String(n.texto || '').trim().slice(0, 500),
                        String(n.enlace || '/menu').trim().slice(0, 120),
                        n.leida ? 1 : 0
                    ]
                );
            }
        } catch (e) {
            // Ignorar si no existe la tabla
        }
    }

    res.json({ ok: true });
});

// --- Módulos institucionales y de proyección a futuro ---

router.get('/sobre_nosotros', (req, res) => {
    res.render('sobre_nosotros', {
        etiqueta: 'Sobre Nosotros - Comida Típica de Mamá Luz',
        title: 'Sobre Nosotros | Comida Típica de Mamá Luz',
        usuario: (req.session && req.session.usuario) ? req.session.usuario : null,
        pagina: 'sobre_nosotros'
    });
});

router.get('/experiencias', (req, res) => {
    const cabanas = [        
        { 
            nombre: "Cabaña para una persona", 
            imagen: "/img2/cabana_una.jpg", 
            detalles: ["Una habitación.", "Baño privado.", "Cocineta.", "Sala."] 
        },
        { 
            nombre: "Cabaña para dos personas", 
            imagen: "/img2/cabana_dos.jpg", 
            detalles: ["Dos habitaciones.", "Baño privado.", "Cocineta.", "Sala."] 
        },
        { 
            nombre: "Cabaña familiar", 
            imagen: "/img2/cabana_familiar.jpg", 
            detalles: ["Tres habitaciones.", "Baño privado", "Cocineta.", "Sala-comedor."] 
        }
    ];

    res.render('experiencias', {
        etiqueta: 'Cabañas de Páramo (Hospedaje) - Comida Típica de Mamá Luz',
        title: 'Cabañas y Hospedaje en Chuscales',
        cabanas: cabanas,
        usuario: (req.session && req.session.usuario) ? req.session.usuario : null,
        pagina: 'experiencias'
    });
});

router.get('/agroturismo', (req, res) => {
    const serviciosAgroturismo = [
        {
            id: "agro-1",
            titulo: "1. Recorridos rurales",
            precio: 25000,
            imagenes: [
                "/img2/casafinca_1.jpeg",
                "/img2/casafinca_2.jpeg",
                "/img2/recorrido_1.jpeg",
                "/img2/estanque_truchas1.jpeg",
                "/img2/estanque_truchas2.jpeg",
                "/img2/recorrido_2.jpeg",
                "/img2/recorrido_3.jpeg",
                "/img2/recorrido_4.jpeg",
                "/img2/recorrido_5.jpeg",
                "/img2/recorrido_6.jpeg",
                "/img2/recorrido_7.jpeg",
                "/img2/flor_1.jpeg",
                "/img2/flor_2.jpeg",
                "/img2/flor_3.jpeg"                             
            ],
            descripcion: "Caminatas guiadas por fincas, cultivos, senderos naturales y paisajes de montaña. Conocimiento de la flora, la fauna y las tradiciones campesinas."
        },
        {
            id: "agro-2",
            titulo: "2. Experiencia de cosecha",
            precio: 25000,
            imagenes: [
                "/img2/cosecha_papa1.jpeg",
                "/img2/cosecha_papa2.jpeg",
                "/img2/cosecha_papa3.jpeg",
                "/img2/cosecha_papa4.jpeg",
                "/img2/cosecha_papa5.jpeg",
                "/img2/cosecha_papa6.jpeg",
                "/img2/cosecha_papa7.jpeg",
                "/img2/cosecha_papa8.jpeg",
                "/img2/cosecha_col.jpeg",
                "/img2/cosecha_fresa1.jpeg",
                "/img2/cosecha_fresa2.jpeg",
                "/img2/cosecha_fresa3.jpeg",
                "/img2/cosecha_fresa4.jpeg",
                "/img2/cosecha_fresa5.jpeg",
                "/img2/cosecha_fresa6.jpeg",
                "/img2/cosecha_fresa7.jpeg"                             
            ],
            descripcion: "Participación en la recolección de productos agrícolas, como hortalizas, frutas (fresa), papa u otros cultivos propios de la zona, según la temporada."
        }
    ];

    res.render('agroturismo', {
        etiqueta: 'Recorridos & Cosecha - Comida Típica de Mamá Luz',
        title: 'Rutas Agrícolas y Cosecha | Mamá Luz',
        servicios: serviciosAgroturismo,
        usuario: (req.session && req.session.usuario) ? req.session.usuario : null,
        pagina: 'agroturismo'
    });
});

router.get('/ganaderia', (req, res) => {
    const serviciosGanaderia = [
        {
            id: "pecuario-1",
            titulo: "3. Experiencia pecuaria y de granja",
            precio: 25000,
            imagenes: [
                "/img2/ganado_2.jpeg",                
                "/img2/oveja_2.jpeg",                
                "/img2/gallinas_2.jpeg",
                "/img2/gallinas_3.jpeg"   
            ],
            descripcion: "Conocer el ganado bovino, ganado ovino y aves de corral, además de aprender sobre el cuidado de los animales y conocer los pastizales y corrales, y alimentarlos si las condiciones lo permiten."
        },
        {
            id: "pecuario-2",
            titulo: "4. Ordeño tradicional y labores de granja",
            precio: 25000,
            imagenes: [
                "/img2/ganado_1.jpg", 
                "/img2/oveja_1.jpeg",
                "/img2/gallinas_1.jpeg"  
            ],
            descripcion: "Observar cómo se realiza el ordeño, conocer los procesos de extracción de leche, la recolección de huevos frescos de corral, aprender sobre higiene y participar en el ordeño si las condiciones lo permiten."
        }
    ];

    res.render('ganaderia', {
        etiqueta: 'Vivencia Ganadera & Lácteos - Comida Típica de Mamá Luz',
        title: 'Ganadería, Ordeño y Productos Lácteos | Mamá Luz',
        servicios: serviciosGanaderia,
        usuario: (req.session && req.session.usuario) ? req.session.usuario : null,
        pagina: 'ganaderia'
    });
});

// 7. Cerrar Sesión (Soporta /cerrar-sesion y /logout)
const cerrarSesionUsuario = (req, res) => {
    if (req.session) {
        req.session.usuario = null;
        req.session.destroy(() => {
            res.clearCookie('mamaluz.sid');
            res.redirect('/login');
        });
    } else {
        res.clearCookie('mamaluz.sid');
        res.redirect('/login');
    }
};

router.get('/cerrar-sesion', cerrarSesionUsuario);
router.get('/logout', cerrarSesionUsuario);

export default router;