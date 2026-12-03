import { Router } from "express";
import { pool, ejecutarTransaccion } from "../database.js";

const router = Router();


// 1. Consulta de productos y categorías desde MYSQL

async function obtenerProductosBD({ categoria = "Todos", buscar = "" } = {}) {
    let sql = `
        SELECT
            p.id_productos AS id,
            p.nombre,
            p.descripcion,
            p.precio_compra,
            p.precio_venta AS precio,
            p.stock,
            p.fecha_vencimiento,
            p.imagen,
            c.id_categoria,
            c.nombre AS categoria
        FROM productos p
        INNER JOIN categoria c ON p.id_categoria = c.id_categoria
        WHERE 1 = 1
    `;
    const params = [];

    const textoBusqueda = String(buscar || "").trim().toLowerCase().slice(0, 100);
    if (textoBusqueda) {
        sql += " AND (LOWER(p.nombre) LIKE ? OR LOWER(c.nombre) LIKE ?)";
        params.push(`%${textoBusqueda}%`, `%${textoBusqueda}%`);
    } else if (categoria && categoria !== "Todos") {
        sql += " AND c.nombre = ?";
        params.push(String(categoria).trim().slice(0, 60));
    }

    sql += " ORDER BY c.id_categoria ASC, p.id_productos ASC";

    const [filas] = await pool.query(sql, params);
    return filas.map(prod => ({
        ...prod,
        precio: Number(prod.precio || 0),
        precio_compra: Number(prod.precio_compra || 0),
        stock: Number(prod.stock || 0)
    }));
}


// 2. Datos temporales del prototipo

// Pedidos de ejemplo para futuras integraciones.
const pedidosGlobales = [
    { orden: "#1042", cliente: "Carlos Pérez", detalle: "Sancocho de Gallina + Jugo", estado: "En Preparación", total: 28000 },
    { orden: "#1041", cliente: "María Gómez", detalle: "Mote de Queso + Arepa de Choclo", estado: "En Camino", total: 22000 },
    { orden: "#1040", cliente: "Ana Martínez", detalle: "Trucha Frita con Patacón", estado: "Completado", total: 35000 }
];

const CUPONES_SERVIDOR = {
    PARAMO15: { tipo: "PORCENTAJE", valor: 15, minimo: 30000 },
    FOGONGRATIS: { tipo: "ENVIO_GRATIS", valor: 0, minimo: 0 }
};

// Catálogo de respaldo en servidor para experiencias de Agroturismo, Ganadería y Cabañas
const EXPERIENCIAS_AGRO_SERVIDOR = {
    "cabana-1": { id_servicio: 1, nombre: "Cabaña para una persona", tarifa: 30000, modulo: "HOSPEDAJE" },
    "cabana-2": { id_servicio: 2, nombre: "Cabaña para dos personas", tarifa: 50000, modulo: "HOSPEDAJE" },
    "cabana-3": { id_servicio: 3, nombre: "Cabaña familiar", tarifa: 80000, modulo: "HOSPEDAJE" },
    "agro-1": { id_servicio: 4, nombre: "1. Recorridos rurales", tarifa: 25000, modulo: "RECORRIDOS" },
    "agro-2": { id_servicio: 5, nombre: "2. Cosecha campesina de páramo", tarifa: 25000, modulo: "RECORRIDOS" },
    "pecuario-1": { id_servicio: 6, nombre: "3. Experiencia pecuaria y de granja", tarifa: 25000, modulo: "PECUARIA" },
    "pecuario-2": { id_servicio: 7, nombre: "4. Ordeño tradicional y labores de granja", tarifa: 25000, modulo: "PECUARIA" }
};

// Detecta si un identificador corresponde a una experiencia turística/pecuaria/cabaña
function esIdExperiencia(idRaw) {
    return /^(agro-|pecuario-|cabana-|servicio-)/i.test(String(idRaw || "").trim());
}

// Resuelve tarifa y metadatos reales de una experiencia desde MySQL o respaldo en servidor
async function resolverExperienciaServidor(idRaw, nombreFallback = "", precioFallback = 25000, conexion = pool) {
    const clave = String(idRaw || "").trim().toLowerCase();
    const respaldo = EXPERIENCIAS_AGRO_SERVIDOR[clave] || null;
    const idServicioNumerico = respaldo
        ? respaldo.id_servicio
        : Number(clave.replace(/[^0-9]/g, "")) || null;

    try {
        if (idServicioNumerico) {
            const [filas] = await conexion.query(
                "SELECT id_servicio, nombre, modulo, tarifa, capacidad_maxima FROM servicios_agroturismo WHERE id_servicio = ? LIMIT 1",
                [idServicioNumerico]
            );
            if (filas && filas.length > 0) {
                return {
                    id_servicio: filas[0].id_servicio,
                    nombre: filas[0].nombre,
                    modulo: filas[0].modulo,
                    tarifa: Number(filas[0].tarifa || 25000),
                    capacidad_maxima: Number(filas[0].capacidad_maxima || 15)
                };
            }
        }
    } catch (errAgro) {
        // Usar catálogo de respaldo en servidor si la tabla servicios_agroturismo aún no existe
    }

    if (respaldo) {
        return {
            id_servicio: respaldo.id_servicio,
            nombre: respaldo.nombre,
            modulo: respaldo.modulo,
            tarifa: Number(respaldo.tarifa || 25000),
            capacidad_maxima: 15
        };
    }

    return {
        id_servicio: 4,
        nombre: sanearTextoObservacion(nombreFallback, 120) || "Experiencia Rural en Páramo",
        modulo: "RECORRIDOS",
        tarifa: Math.max(0, Number(precioFallback) || 25000),
        capacidad_maxima: 15
    };
}

// Obtiene el carrito de la sesión actual.
function obtenerCarrito(req) {
    if (!req || !req.session) {
        return [];
    }

    if (!Array.isArray(req.session.carrito)) {
        req.session.carrito = [];
    }

    return req.session.carrito;
}

// Devuelve una copia segura del usuario de sesión sin asumir rol administrador por defecto.
function obtenerUsuarioSesionSeguro(req) {
    if (!req || !req.session || !req.session.usuario || typeof req.session.usuario !== "object") {
        return null;
    }
    const rolCrudo = String(req.session.usuario.rol || "").trim().toLowerCase();
    const correoActual = String(req.session.usuario.correo || "").trim().toLowerCase();
    const esAdmin = req.session.usuario.es_admin === true ||
        ["administrador", "admin", "superadmin", "administradora"].includes(rolCrudo) ||
        correoActual === "admin@mamaluz.com";

    const rolActual = esAdmin ? "administrador" : "cliente";
    req.session.usuario.rol = rolActual;
    req.session.usuario.es_admin = esAdmin;
    return req.session.usuario;
}

// Resuelve el nombre real y legible del comprador desde el pedido o la sesión autenticada.
function resolverNombreRealComprador(pedidoPendiente = {}, usuarioActual = {}) {
    const candidatos = [
        pedidoPendiente.nombreQuienRecoge,
        pedidoPendiente.nombreClienteMesa,
        usuarioActual.nombreCompleto,
        usuarioActual.nombre,
        usuarioActual.usuario
    ];

    for (const candidato of candidatos) {
        const limpio = sanearTextoObservacion(candidato, 100);
        if (limpio && limpio.toLowerCase() !== "cliente") {
            return limpio;
        }
    }

    return sanearTextoObservacion(usuarioActual.nombreCompleto || usuarioActual.nombre, 100) || "Cliente Web";
}

// Calcula el valor total del carrito consultando precios vigentes en MySQL (productos + experiencias).
async function calcularTotalCarrito(items) {
    if (!Array.isArray(items) || items.length === 0) {
        return 0;
    }

    const productosBD = await obtenerProductosBD();

    return items.reduce((suma, item) => {
        const cantidadItem = Number(item.cantidad || 0);
        if (!Number.isInteger(cantidadItem) || cantidadItem <= 0) {
            return suma;
        }

        if (item.esExperiencia || esIdExperiencia(item.id_producto || item.id_productos)) {
            return suma + (Number(item.precio || 0) * cantidadItem);
        }

        const producto = productosBD.find(
            p => Number(p.id) === Number(item.id_producto) || p.nombre === item.plato
        );

        if (producto) {
            return suma + (Number(producto.precio || 0) * cantidadItem);
        }

        return suma;
    }, 0);
}

// Normaliza y sanea observaciones de texto para evitar entradas excesivas o caracteres de control.
function sanearTextoObservacion(valor, maxLen = 180) {
    if (!valor) return null;
    const limpio = String(valor).replace(/[\u0000-\u001F\u007F]/g, "").trim();
    if (!limpio) return null;
    return limpio.slice(0, maxLen);
}

// Valida modalidad permitida en el servidor.
function validarModalidadEntrega(valor) {
    const modalidad = String(valor || "").trim().toUpperCase();
    return ["DOMICILIO", "MESA", "LLEVAR"].includes(modalidad) ? modalidad : "DOMICILIO";
}

// Valida y calcula descuento en servidor contra tabla promociones de MySQL (con respaldo seguro).
async function calcularDescuentoServidor(codigoRaw, subtotal, conexion = pool) {
    const codigo = String(codigoRaw || "").trim().toUpperCase().slice(0, 30);
    if (!codigo) {
        return { cupon: "", descuento: 0 };
    }

    const sub = Number(subtotal || 0);

    try {
        const [filas] = await conexion.query(
            `SELECT codigo, tipo, valor, minimo_compra
             FROM promociones
             WHERE UPPER(codigo) = ? AND activa = 1
               AND (fecha_vencimiento IS NULL OR fecha_vencimiento >= CURDATE())
             LIMIT 1`,
            [codigo]
        );

        if (filas && filas.length > 0) {
            const promo = filas[0];
            const minimo = Number(promo.minimo_compra || 0);
            const valor = Number(promo.valor || 0);
            const tipo = String(promo.tipo || "").toUpperCase();

            if (sub < minimo) {
                return { cupon: "", descuento: 0 };
            }

            if (tipo === "PORCENTAJE") {
                return {
                    cupon: promo.codigo,
                    descuento: Math.round((sub * valor) / 100)
                };
            }

            if (tipo === "MONTO_FIJO") {
                return {
                    cupon: promo.codigo,
                    descuento: Math.min(Math.round(valor), sub)
                };
            }

            return { cupon: promo.codigo, descuento: 0 };
        }
    } catch (errPromo) {
        // Usar catálogo de respaldo en servidor si la tabla promociones no está disponible
    }

    const config = CUPONES_SERVIDOR[codigo];
    if (!config || sub < Number(config.minimo || 0)) {
        return { cupon: "", descuento: 0 };
    }

    if (config.tipo === "PORCENTAJE") {
        return {
            cupon: codigo,
            descuento: Math.round((sub * Number(config.valor || 0)) / 100)
        };
    }

    return { cupon: codigo, descuento: 0 };
}


// 3. Rutas de navegación

router.get("/", (req, res) => {
    res.render("index", {
        etiqueta: "Comida Típica de Mamá Luz - Sitio Web Oficial",
        hora: new Date().toLocaleString("es-CO"),
        usuario: obtenerUsuarioSesionSeguro(req),
        pagina: "inicio"
    });
});

router.get("/contactos", (req, res) => {
    res.render("contactos", {
        etiqueta: "Contactos Empresariales - Comida Típica de Mamá Luz",
        usuario: obtenerUsuarioSesionSeguro(req),
        mensaje: req.query.enviado ? "¡Tu mensaje ha sido recibido! Pronto nos comunicaremos contigo." : null,
        pagina: "contactos"
    });
});

router.post("/contactos", async (req, res) => {
    try {
        const body = req.body || {};
        const nombreCompleto = sanearTextoObservacion(body.nombre_completo || body.nombre, 100);
        const correo = sanearTextoObservacion(body.correo, 120);
        const telefono = sanearTextoObservacion(body.telefono, 20);
        const tipoSolicitud = sanearTextoObservacion(body.tipo_solicitud, 50) || "Consulta";
        const asunto = sanearTextoObservacion(body.asunto, 150) || "Contacto Web";
        const mensaje = sanearTextoObservacion(body.mensaje, 1000);

        if (!nombreCompleto || !correo || !mensaje) {
            return res.status(400).render("contactos", {
                etiqueta: "Contactos Empresariales - Comida Típica de Mamá Luz",
                usuario: obtenerUsuarioSesionSeguro(req),
                mensaje: "Por favor completa tu nombre, correo y mensaje.",
                pagina: "contactos"
            });
        }

        await pool.query(
            `INSERT INTO mensajes_contacto (nombre_completo, correo, telefono, tipo_solicitud, asunto, mensaje)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [nombreCompleto, correo, telefono || "N/A", tipoSolicitud, asunto, mensaje]
        ).catch(() => {});

        return res.redirect("/contactos?enviado=true");
    } catch (error) {
        console.error("Error en POST /contactos:", error.message);
        return res.status(500).render("contactos", {
            etiqueta: "Contactos Empresariales - Comida Típica de Mamá Luz",
            usuario: obtenerUsuarioSesionSeguro(req),
            mensaje: "No se pudo registrar el mensaje temporalmente. Intenta nuevamente.",
            pagina: "contactos"
        });
    }
});

router.get("/sobre_nosotros", (req, res) => {
    res.render("sobre_nosotros", {
        etiqueta: "Sobre Nosotros - Nuestra Historia y Tradición",
        usuario: obtenerUsuarioSesionSeguro(req),
        pagina: "sobre_nosotros"
    });
});


// 4. Menú, búsqueda y filtrado (desde MYSQL)

router.get("/menu", async (req, res) => {
    try {
        const carrito = obtenerCarrito(req);
        const categoriaSeleccionada = req.query.categoria || "Todos";
        const textoBusqueda = req.query.buscar || "";
        const avisoAcceso = req.query.acceso === "restringido"
            ? "Acceso restringido: esa sección es exclusiva para administradores."
            : null;

        const productosFiltrados = await obtenerProductosBD({
            categoria: categoriaSeleccionada,
            buscar: textoBusqueda
        });

        res.render("menu", {
            etiqueta: "Nuestros Platos y Productos - Comida Típica de Mamá Luz",
            productos: productosFiltrados,
            categoriaActual: categoriaSeleccionada,
            carrito,
            usuario: obtenerUsuarioSesionSeguro(req) || {},
            mensaje: avisoAcceso,
            pagina: "menu"
        });
    } catch (error) {
        console.error("Error al consultar /menu desde MySQL:", error.message);
        res.status(500).send("Error al cargar el menú desde la base de datos.");
    }
});


// 5. Carrito de compras

router.get("/carrito", async (req, res) => {
    try {
        const carrito = obtenerCarrito(req);
        const productosBD = await obtenerProductosBD();

        // Sincronizar precios del carrito en sesión contra valores vigentes en MySQL
        for (const item of carrito) {
            if (item.esExperiencia || esIdExperiencia(item.id_producto || item.id_productos)) {
                continue;
            }
            const prodVig = productosBD.find(
                p => Number(p.id) === Number(item.id_producto) || p.nombre === item.plato
            );
            if (prodVig) {
                item.id_producto = prodVig.id;
                item.precio = Number(prodVig.precio || 0);
            }
        }

        const total = await calcularTotalCarrito(carrito);
        const mesaDetectada = sanearTextoObservacion(req.query.mesa, 40);

        res.render("carrito", {
            etiqueta: "Carrito de Compras - Comida Típica de Mamá Luz",
            productos: productosBD,
            carrito,
            total,
            mesaDetectada,
            usuario: obtenerUsuarioSesionSeguro(req) || {},
            mensaje: null,
            pagina: "menu"
        });
    } catch (error) {
        console.error("Error al cargar /carrito:", error.message);
        res.status(500).send("Error al cargar el carrito de compras.");
    }
});

// Endpoint API JSON para agregar experiencias (Agroturismo, Ganadería, Cabañas) o productos al carrito
router.post("/carrito/agregar", async (req, res) => {
    try {
        const carrito = obtenerCarrito(req);
        const body = req.body || {};
        const idRaw = String(body.id_productos || body.id_producto || body.id || "").trim();
        const cantidad = Math.max(1, Math.min(50, parseInt(body.cantidad || body.personas, 10) || 1));

        if (esIdExperiencia(idRaw)) {
            const exp = await resolverExperienciaServidor(
                idRaw,
                body.nombre || body.plato,
                body.precio || body.tarifa
            );
            const fechaReserva = sanearTextoObservacion(
                body.fecha || body.fecha_tentativa || body.fecha_inicio,
                30
            );
            const observacionReserva = sanearTextoObservacion(body.observaciones || body.observacionPlato, 180);
            const etiquetaPlato = fechaReserva ? `${exp.nombre} (Fecha: ${fechaReserva})` : exp.nombre;

            const existente = carrito.find(
                it => String(it.id_producto) === idRaw && String(it.fechaReserva || "") === String(fechaReserva || "")
            );

            if (existente) {
                existente.cantidad = Math.min(exp.capacidad_maxima, Number(existente.cantidad || 0) + cantidad);
            } else {
                carrito.push({
                    id_producto: idRaw,
                    id_servicio: exp.id_servicio,
                    plato: etiquetaPlato,
                    nombreBase: exp.nombre,
                    modulo: exp.modulo,
                    precio: exp.tarifa,
                    cantidad,
                    esExperiencia: true,
                    fechaReserva: fechaReserva || null,
                    opcionSabor: fechaReserva ? `Fecha tentativa: ${fechaReserva}` : `Modalidad: ${exp.modulo}`,
                    observacionPlato: observacionReserva
                });
            }

            const total = await calcularTotalCarrito(carrito);
            return req.session.save(() => {
                res.json({
                    ok: true,
                    mensaje: "Reserva agregada al carrito correctamente.",
                    carrito,
                    totalItems: carrito.reduce((acc, it) => acc + Number(it.cantidad || 0), 0),
                    total
                });
            });
        }

        const idProductoNum = Number(idRaw || 0);
        const nombrePlato = sanearTextoObservacion(body.plato || body.nombre, 200);
        const [filas] = (Number.isInteger(idProductoNum) && idProductoNum > 0)
            ? await pool.query(
                "SELECT id_productos, nombre, precio_venta, stock FROM productos WHERE id_productos = ? LIMIT 1",
                [idProductoNum]
            )
            : await pool.query(
                "SELECT id_productos, nombre, precio_venta, stock FROM productos WHERE nombre = ? LIMIT 1",
                [nombrePlato || ""]
            );

        if (!filas || filas.length === 0) {
            return res.status(404).json({ ok: false, mensaje: "Producto o experiencia no encontrada." });
        }

        const prod = filas[0];
        const stockDisponible = Number(prod.stock || 0);
        const cantidadActualEnCarrito = carrito
            .filter(item => !item.esExperiencia && (Number(item.id_producto) === Number(prod.id_productos) || item.plato === prod.nombre))
            .reduce((acc, item) => acc + Number(item.cantidad || 0), 0);

        if (stockDisponible <= 0 || (cantidadActualEnCarrito + cantidad) > stockDisponible) {
            return res.status(400).json({
                ok: false,
                mensaje: `Stock insuficiente para ${prod.nombre} (disponibles: ${stockDisponible}).`
            });
        }

        carrito.push({
            id_producto: prod.id_productos,
            plato: prod.nombre,
            precio: Number(prod.precio_venta || 0),
            cantidad,
            opcionSabor: null,
            observacionPlato: sanearTextoObservacion(body.observacionPlato, 180)
        });

        const total = await calcularTotalCarrito(carrito);
        return req.session.save(() => {
            res.json({
                ok: true,
                mensaje: "Producto agregado al carrito correctamente.",
                carrito,
                totalItems: carrito.reduce((acc, it) => acc + Number(it.cantidad || 0), 0),
                total
            });
        });
    } catch (error) {
        console.error("Error en POST /carrito/agregar:", error.message);
        return res.status(500).json({ ok: false, mensaje: "No se pudo registrar el ítem en el carrito del servidor." });
    }
});

// Agregar producto o experiencia al carrito validando existencia y stock en MySQL.
router.post("/pedir", async (req, res) => {
    try {
        const carrito = obtenerCarrito(req);
        const { id_producto, id_productos, id, plato, nombre, cantidad, opcionSabor, observacionPlato, fecha, fecha_tentativa } = req.body || {};

        const cantidadValidada = Number(cantidad);
        if (!Number.isInteger(cantidadValidada) || cantidadValidada <= 0 || cantidadValidada > 50) {
            return res.redirect("/menu");
        }

        const idCrudo = String(id_producto || id_productos || id || "").trim();

        // Soporte para reservas de Agroturismo, Ganadería y Cabañas enviadas por formulario tradicional
        if (esIdExperiencia(idCrudo)) {
            const exp = await resolverExperienciaServidor(idCrudo, plato || nombre, req.body?.precio);
            const fechaReserva = sanearTextoObservacion(fecha || fecha_tentativa, 30);
            const etiquetaPlato = fechaReserva ? `${exp.nombre} (Fecha: ${fechaReserva})` : exp.nombre;

            carrito.push({
                id_producto: idCrudo,
                id_servicio: exp.id_servicio,
                plato: etiquetaPlato,
                nombreBase: exp.nombre,
                modulo: exp.modulo,
                precio: exp.tarifa,
                cantidad: cantidadValidada,
                esExperiencia: true,
                fechaReserva: fechaReserva || null,
                opcionSabor: fechaReserva ? `Fecha tentativa: ${fechaReserva}` : `Modalidad: ${exp.modulo}`,
                observacionPlato: sanearTextoObservacion(observacionPlato, 180)
            });

            return res.redirect("/carrito");
        }

        const idProductoNum = Number(idCrudo || 0);
        const nombrePlato = String(plato || nombre || "").trim().slice(0, 200);
        if ((!Number.isInteger(idProductoNum) || idProductoNum <= 0) && !nombrePlato) {
            return res.redirect("/menu");
        }

        const [filas] = (Number.isInteger(idProductoNum) && idProductoNum > 0)
            ? await pool.query(
                "SELECT id_productos, nombre, precio_venta, stock FROM productos WHERE id_productos = ? LIMIT 1",
                [idProductoNum]
            )
            : await pool.query(
                "SELECT id_productos, nombre, precio_venta, stock FROM productos WHERE nombre = ? LIMIT 1",
                [nombrePlato]
            );

        if (!filas || filas.length === 0) {
            return res.redirect("/menu");
        }

        const productoBD = filas[0];
        const stockDisponible = Number(productoBD.stock || 0);
        const cantidadActualEnCarrito = carrito
            .filter(item => !item.esExperiencia && (Number(item.id_producto) === Number(productoBD.id_productos) || item.plato === productoBD.nombre))
            .reduce((acc, item) => acc + Number(item.cantidad || 0), 0);

        const todosProductos = await obtenerProductosBD();

        if (stockDisponible <= 0 || (cantidadActualEnCarrito + cantidadValidada) > stockDisponible) {
            return res.status(400).render("menu", {
                etiqueta: "Nuestros Platos y Productos - Comida Típica de Mamá Luz",
                productos: todosProductos,
                categoriaActual: "Todos",
                carrito,
                usuario: obtenerUsuarioSesionSeguro(req) || {},
                mensaje: `Stock insuficiente para "${productoBD.nombre}" (disponibles: ${stockDisponible}).`,
                pagina: "menu"
            });
        }

        carrito.push({
            id_producto: productoBD.id_productos,
            plato: productoBD.nombre,
            precio: Number(productoBD.precio_venta || 0),
            cantidad: cantidadValidada,
            opcionSabor: opcionSabor
                ? `Sabor: ${sanearTextoObservacion(opcionSabor, 60)}`
                : null,
            observacionPlato: sanearTextoObservacion(observacionPlato, 180)
        });

        res.render("menu", {
            etiqueta: "Nuestros Platos y Productos - Comida Típica de Mamá Luz",
            productos: todosProductos,
            categoriaActual: "Todos",
            carrito,
            usuario: obtenerUsuarioSesionSeguro(req) || {},
            mensaje: "¡Producto añadido correctamente con tu selección!",
            pagina: "menu"
        });
    } catch (error) {
        console.error("Error al agregar producto en /pedir:", error.message);
        res.status(500).send("Error al añadir el producto al carrito.");
    }
});

// Actualizar cantidad de un producto o experiencia validando rango y stock en MySQL.
router.post("/actualizar-cantidad", async (req, res) => {
    try {
        const carrito = obtenerCarrito(req);

        const indice = Number(req.body.index);
        const cantidad = Number(req.body.cantidad);

        if (
            Number.isInteger(indice) &&
            indice >= 0 &&
            indice < carrito.length &&
            Number.isInteger(cantidad)
        ) {
            if (cantidad > 0 && cantidad <= 50) {
                const itemActual = carrito[indice];
                if (itemActual.esExperiencia || esIdExperiencia(itemActual.id_producto)) {
                    carrito[indice].cantidad = Math.min(15, cantidad);
                } else {
                    const [filas] = await pool.query(
                        "SELECT precio_venta, stock FROM productos WHERE id_productos = ? OR nombre = ? LIMIT 1",
                        [itemActual.id_producto || 0, itemActual.plato]
                    );
                    if (filas.length > 0) {
                        const stockMax = Number(filas[0].stock || 0);
                        carrito[indice].precio = Number(filas[0].precio_venta || carrito[indice].precio || 0);
                        carrito[indice].cantidad = stockMax > 0 ? Math.min(cantidad, stockMax) : cantidad;
                    } else {
                        carrito[indice].cantidad = cantidad;
                    }
                }
            } else if (cantidad <= 0) {
                carrito.splice(indice, 1);
            }
        }

        res.redirect("/carrito");
    } catch (error) {
        console.error("Error al actualizar cantidad en /actualizar-cantidad:", error.message);
        res.redirect("/carrito");
    }
});

// Eliminar un producto.
router.post("/eliminar-item", (req, res) => {
    const carrito = obtenerCarrito(req);
    const indice = Number(req.body.index);

    if (
        Number.isInteger(indice) &&
        indice >= 0 &&
        indice < carrito.length
    ) {
        carrito.splice(indice, 1);
    }

    res.redirect("/carrito");
});

// Vaciar carrito.
router.post("/limpiar-pedido", (req, res) => {
    if (req.session) {
        req.session.carrito = [];
        delete req.session.pedidoPendiente;
    }
    res.redirect("/carrito");
});


// 6. Confirmación del pedido (recálculo íntegro en servidor de subtotal, cupón y total)

router.post("/confirmar-pedido", async (req, res) => {
    try {
        const carrito = obtenerCarrito(req);

        if (carrito.length === 0) {
            return res.redirect("/menu");
        }

        const subtotal = await calcularTotalCarrito(carrito);
        const {
            tipoModalidad,
            direccion,
            barrioVereda,
            referencia,
            urlMapsCliente,
            numeroMesa,
            nombreClienteMesa,
            observacionesCocina,
            horaAproximada,
            nombreQuienRecoge,
            telefonoContactoLlevar,
            telefonoDomicilio,
            medioContacto,
            cuponAplicado
        } = req.body || {};

        const modalidadValidada = validarModalidadEntrega(tipoModalidad);

        const { cupon, descuento } = await calcularDescuentoServidor(cuponAplicado, subtotal);
        const total = Math.max(0, subtotal - descuento);

        const pedidoPendiente = {
            tipoModalidad: modalidadValidada,
            direccion: sanearTextoObservacion(direccion, 150),
            barrioVereda: sanearTextoObservacion(barrioVereda, 80),
            referencia: sanearTextoObservacion(referencia, 150),
            urlMapsCliente: sanearTextoObservacion(urlMapsCliente, 250),
            numeroMesa: sanearTextoObservacion(numeroMesa, 80),
            nombreClienteMesa: sanearTextoObservacion(nombreClienteMesa, 100),
            observacionesCocina: sanearTextoObservacion(observacionesCocina, 180),
            horaAproximada: sanearTextoObservacion(horaAproximada, 20),
            nombreQuienRecoge: sanearTextoObservacion(nombreQuienRecoge, 100),
            telefonoContactoLlevar: sanearTextoObservacion(telefonoContactoLlevar || telefonoDomicilio, 20),
            medioContacto: sanearTextoObservacion(medioContacto, 60) || "Correo Electrónico",
            cuponAplicado: cupon,
            descuentoAplicado: descuento,
            subtotal,
            total
        };

        if (req.session) {
            req.session.pedidoPendiente = pedidoPendiente;
        }

        res.render("pago", {
            etiqueta: "Selecciona tu Método de Pago - Comida Típica de Mamá Luz",
            subtotal,
            total,
            carrito,
            pedidoPendiente,
            usuario: obtenerUsuarioSesionSeguro(req) || {},
            pagina: "menu"
        });
    } catch (error) {
        console.error("Error en /confirmar-pedido:", error.message);
        res.status(500).send("Error al preparar el resumen del pedido.");
    }
});


// 7. Procesamiento de pago y registro en MYSQL (transacción para platos y reservas de agroturismo)

router.post("/procesar-pago", async (req, res) => {
    const carrito = obtenerCarrito(req);

    if (carrito.length === 0) {
        return res.redirect("/menu");
    }

    try {
        const { metodoPago, efectivoConCuanto } = req.body || {};
        const pedidoPendiente = (req.session && req.session.pedidoPendiente) ? req.session.pedidoPendiente : {};

        const metodosPago = {
            efectivo: "Efectivo contra entrega",
            nequi: "Nequi / Daviplata",
            wompi: "Pago en Línea (Wompi / PSE)"
        };

        const nombreMetodo = metodosPago[metodoPago] || "Efectivo contra entrega";
        const modalidadEntrega = validarModalidadEntrega(pedidoPendiente.tipoModalidad);
        const itemsCarrito = [...carrito];
        const usuarioActual = obtenerUsuarioSesionSeguro(req) || {};

        const nombreCliente = resolverNombreRealComprador(pedidoPendiente, usuarioActual);

        const telefonoEntrega = sanearTextoObservacion(
            pedidoPendiente.telefonoContactoLlevar || usuarioActual.telefono,
            20
        ) || "N/A";

        const direccionEntrega = sanearTextoObservacion(
            modalidadEntrega === "MESA"
                ? (pedidoPendiente.numeroMesa || "Mesa en restaurante")
                : (pedidoPendiente.direccion || usuarioActual.direccion || usuarioActual.direccionPredeterminada),
            150
        ) || "Popayán, Cauca";

        const observacionesVenta = sanearTextoObservacion(
            pedidoPendiente.observacionesCocina || usuarioActual.notas,
            250
        );

        const resultadoTx = await ejecutarTransaccion(async (connection) => {
            // 1. Confidencialidad e Integridad: id_cliente proviene únicamente de la sesión autenticada (nunca de req.body)
            let idCliente = usuarioActual.id_cliente ? Number(usuarioActual.id_cliente) : null;
            if (!idCliente && usuarioActual.correo) {
                const [clientesExistentes] = await connection.query(
                    "SELECT id_cliente, nombre FROM clientes WHERE LOWER(correo) = ? LIMIT 1",
                    [String(usuarioActual.correo).trim().toLowerCase()]
                );
                if (clientesExistentes.length > 0) {
                    idCliente = clientesExistentes[0].id_cliente;
                }
            }

            // Sincronizar también el nombre real en la tabla clientes si el perfil autenticado ya fue personalizado
            if (idCliente && nombreCliente && nombreCliente !== "Cliente Web") {
                await connection.query(
                    "UPDATE clientes SET nombre = ? WHERE id_cliente = ? AND (nombre IS NULL OR TRIM(nombre) = '' OR LOWER(TRIM(nombre)) = 'cliente')",
                    [nombreCliente, idCliente]
                ).catch(() => {});
            }

            // 2. Obtener o crear empleado asignado en la tabla empleados
            const [empleadosExistentes] = await connection.query(
                "SELECT id_empleado FROM empleados ORDER BY id_empleado ASC LIMIT 1"
            );
            let idEmpleado = empleadosExistentes.length > 0 ? empleadosExistentes[0].id_empleado : null;
            if (!idEmpleado) {
                const [insertEmpleado] = await connection.query(
                    "INSERT INTO empleados (nombre, cargo) VALUES (?, ?)",
                    ["Ana Bahos", "Chef Principal"]
                );
                idEmpleado = insertEmpleado.insertId;
            }

            // 3. Separar platos del restaurante vs reservas de Agroturismo / Ganadería / Cabañas
            const platosCarrito = itemsCarrito.filter(it => !it.esExperiencia && !esIdExperiencia(it.id_producto));
            const experienciasCarrito = itemsCarrito.filter(it => it.esExperiencia || esIdExperiencia(it.id_producto));

            const itemsResueltos = [];
            const reservasResueltas = [];
            let subtotalCalculado = 0;

            for (const item of platosCarrito) {
                const cantidadSolicitada = Number(item.cantidad);
                if (!Number.isInteger(cantidadSolicitada) || cantidadSolicitada <= 0 || cantidadSolicitada > 50) {
                    throw new Error(`Cantidad inválida para "${item.plato}"`);
                }

                const [prodRows] = item.id_producto
                    ? await connection.query(
                        "SELECT id_productos, nombre, precio_venta, stock FROM productos WHERE id_productos = ? FOR UPDATE",
                        [Number(item.id_producto)]
                    )
                    : await connection.query(
                        "SELECT id_productos, nombre, precio_venta, stock FROM productos WHERE nombre = ? FOR UPDATE",
                        [item.plato]
                    );

                if (prodRows.length === 0) {
                    throw new Error(`Producto no encontrado en BD: ${item.plato}`);
                }

                const prod = prodRows[0];
                const stockActual = Number(prod.stock);
                const precioUnitario = Number(prod.precio_venta);

                if (stockActual < cantidadSolicitada) {
                    throw new Error(
                        `Stock insuficiente para "${prod.nombre}". Disponible: ${stockActual}, solicitado: ${cantidadSolicitada}`
                    );
                }

                const detallePersonalizacion = [item.opcionSabor, item.observacionPlato]
                    .filter(Boolean)
                    .join(" | ")
                    .slice(0, 150) || null;

                itemsResueltos.push({
                    id_productos: prod.id_productos,
                    nombre: prod.nombre,
                    cantidad: cantidadSolicitada,
                    precio: precioUnitario,
                    personalizacion: detallePersonalizacion
                });

                subtotalCalculado += precioUnitario * cantidadSolicitada;
            }

            for (const expItem of experienciasCarrito) {
                const cantidadPersonas = Number(expItem.cantidad);
                if (!Number.isInteger(cantidadPersonas) || cantidadPersonas <= 0 || cantidadPersonas > 50) {
                    throw new Error(`Cantidad de cupos inválida para "${expItem.plato}"`);
                }

                const expInfo = await resolverExperienciaServidor(
                    expItem.id_producto,
                    expItem.nombreBase || expItem.plato,
                    expItem.precio,
                    connection
                );

                const fechaInicio = /^\d{4}-\d{2}-\d{2}$/.test(String(expItem.fechaReserva || ""))
                    ? String(expItem.fechaReserva)
                    : new Date().toISOString().slice(0, 10);

                const totalReserva = expInfo.tarifa * cantidadPersonas;
                reservasResueltas.push({
                    id_servicio: expInfo.id_servicio,
                    nombre: expItem.plato || expInfo.nombre,
                    cantidad: cantidadPersonas,
                    precio: expInfo.tarifa,
                    total: totalReserva,
                    fecha_inicio: fechaInicio,
                    observaciones: sanearTextoObservacion(expItem.observacionPlato || observacionesVenta, 250)
                });

                subtotalCalculado += totalReserva;
            }

            // 4. Revalidar cupón y calcular descuento y total finales en el servidor
            const { cupon: cuponValido, descuento: descuentoValido } = await calcularDescuentoServidor(
                pedidoPendiente.cuponAplicado,
                subtotalCalculado,
                connection
            );
            const totalCalculado = Math.max(0, subtotalCalculado - descuentoValido);

            let idVenta = null;
            let numeroOrden = "";

            // 5. Registrar venta de platos en `ventas` y `detalle_venta` si hay productos del restaurante
            if (itemsResueltos.length > 0) {
                const subtotalPlatos = itemsResueltos.reduce((acc, it) => acc + (it.precio * it.cantidad), 0);
                const descuentoPlatos = Math.min(descuentoValido, subtotalPlatos);
                const totalPlatos = Math.max(0, subtotalPlatos - descuentoPlatos);

                let ventaResult;
                try {
                    [ventaResult] = await connection.query(
                        `INSERT INTO ventas (
                            id_cliente,
                            cliente_ocasional,
                            telefono_entrega,
                            direccion_entrega,
                            modalidad_entrega,
                            codigo_cupon,
                            descuento,
                            id_empleado,
                            metodo_pago,
                            estado,
                            observaciones,
                            total
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'En cocina', ?, ?)`,
                        [
                            idCliente,
                            nombreCliente,
                            telefonoEntrega,
                            direccionEntrega,
                            modalidadEntrega,
                            cuponValido || null,
                            descuentoPlatos,
                            idEmpleado,
                            nombreMetodo,
                            observacionesVenta,
                            totalPlatos
                        ]
                    );
                } catch (errVentaCol) {
                    if (errVentaCol && errVentaCol.code === "ER_BAD_FIELD_ERROR") {
                        [ventaResult] = await connection.query(
                            `INSERT INTO ventas (
                                id_cliente,
                                cliente_ocasional,
                                id_empleado,
                                metodo_pago,
                                estado,
                                total
                            ) VALUES (?, ?, ?, ?, 'En cocina', ?)`,
                            [idCliente, nombreCliente, idEmpleado, nombreMetodo, totalPlatos]
                        );
                    } else {
                        throw errVentaCol;
                    }
                }

                idVenta = ventaResult.insertId;
                numeroOrden = `#${idVenta}`;

                await connection.query(
                    "UPDATE ventas SET numero_orden = ? WHERE id_venta = ?",
                    [numeroOrden, idVenta]
                );

                for (const det of itemsResueltos) {
                    try {
                        await connection.query(
                            "INSERT INTO detalle_venta (id_venta, id_productos, cantidad, precio, personalizacion) VALUES (?, ?, ?, ?, ?)",
                            [idVenta, det.id_productos, det.cantidad, det.precio, det.personalizacion]
                        );
                    } catch (errDetCol) {
                        if (errDetCol && errDetCol.code === "ER_BAD_FIELD_ERROR") {
                            await connection.query(
                                "INSERT INTO detalle_venta (id_venta, id_productos, cantidad, precio) VALUES (?, ?, ?, ?)",
                                [idVenta, det.id_productos, det.cantidad, det.precio]
                            );
                        } else {
                            throw errDetCol;
                        }
                    }
                }
            }

            // 6. Registrar reservas de Agroturismo / Ganadería / Cabañas en `reservas_agroturismo`
            for (const resAgro of reservasResueltas) {
                const codigoReserva = `RES-${Date.now().toString().slice(-5)}`;
                await connection.query(
                    `INSERT INTO reservas_agroturismo (
                        codigo_reserva,
                        id_cliente,
                        nombre_visitante,
                        telefono_visitante,
                        id_servicio,
                        fecha_inicio,
                        fecha_fin,
                        cantidad_personas,
                        total,
                        estado,
                        observaciones
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Confirmada', ?)`,
                    [
                        codigoReserva,
                        idCliente,
                        nombreCliente,
                        telefonoEntrega,
                        resAgro.id_servicio,
                        resAgro.fecha_inicio,
                        resAgro.fecha_inicio,
                        resAgro.cantidad,
                        resAgro.total,
                        resAgro.observaciones
                    ]
                ).catch(() => {});

                if (!numeroOrden) {
                    numeroOrden = codigoReserva;
                }
            }

            // 7. Generar notificación automática al cliente autenticado si tiene id_cliente
            if (idCliente) {
                await connection.query(
                    `INSERT INTO notificaciones (id_cliente, tipo, texto, enlace, leida)
                     VALUES (?, ?, ?, '/menu', 0)`,
                    [
                        idCliente,
                        `¡Solicitud ${numeroOrden} Confirmada!`,
                        `Tu orden/reserva por $${totalCalculado.toLocaleString("es-CO")} fue registrada con éxito.`
                    ]
                ).catch(() => {});
            }

            return {
                idVenta,
                numeroOrden,
                itemsResueltos,
                reservasResueltas,
                subtotalCalculado,
                cuponValido,
                descuentoValido,
                totalCalculado
            };
        });

        const {
            idVenta,
            numeroOrden,
            itemsResueltos,
            reservasResueltas,
            subtotalCalculado,
            cuponValido,
            descuentoValido,
            totalCalculado
        } = resultadoTx;

        const resumenTodosItems = [
            ...itemsResueltos.map(it => ({ plato: it.nombre, cantidad: it.cantidad, precio: it.precio })),
            ...reservasResueltas.map(rs => ({ plato: rs.nombre, cantidad: rs.cantidad, precio: rs.precio }))
        ];

        const primerItem = resumenTodosItems[0].plato;
        const detalleOrden = resumenTodosItems.length > 1
            ? `${primerItem} (+${resumenTodosItems.length - 1} más)`
            : primerItem;

        pedidosGlobales.unshift({
            orden: numeroOrden,
            cliente: nombreCliente,
            detalle: detalleOrden,
            estado: itemsResueltos.length > 0 ? "En cocina" : "Confirmada",
            total: totalCalculado
        });

        const mensajeRespuesta =
            `¡Tu pago mediante ${nombreMetodo} ha sido registrado con éxito! 🛵 Tu solicitud ya está confirmada.`;

        const datosConfirmacion = {
            etiqueta: "Confirmación de Pedido - Comida Típica de Mamá Luz",
            idVenta: idVenta || 0,
            numeroOrden,
            productosComprados: resumenTodosItems,
            subtotal: subtotalCalculado,
            descuento: descuentoValido,
            cuponAplicado: cuponValido,
            metodoPago: nombreMetodo,
            modalidad: modalidadEntrega,
            efectivoConCuanto: Math.max(0, Number(efectivoConCuanto) || 0),
            total: totalCalculado,
            usuario: usuarioActual,
            mensaje: mensajeRespuesta,
            pagina: "menu"
        };

        if (req.session) {
            req.session.carrito = [];
            delete req.session.pedidoPendiente;
            return req.session.save(() => {
                res.render("confirmacion", datosConfirmacion);
            });
        }

        res.render("confirmacion", datosConfirmacion);
    } catch (error) {
        console.error("Error en transacción /procesar-pago:", error.message);
        res.status(400).send(
            error.message && error.message.startsWith("Stock insuficiente")
                ? error.message
                : "Error al registrar la venta y actualizar el inventario en la base de datos."
        );
    }
});

export default router;