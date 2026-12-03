import { Router } from 'express';
import { pool } from '../database.js';

const router = Router();

function esRolAdministrador(usuario) {
    if (!usuario || typeof usuario !== 'object') return false;
    const rol = String(usuario.rol || usuario.tipo || usuario.role || usuario.perfil || usuario.cargo || '').trim().toLowerCase();
    const correo = String(usuario.correo || usuario.email || '').trim().toLowerCase();
    const flagAdmin = usuario.es_admin === true || usuario.esAdmin === true || usuario.isAdmin === true;

    return (
        flagAdmin ||
        ['administrador', 'admin', 'superadmin', 'administradora'].includes(rol) ||
        correo === 'admin@mamaluz.com'
    );
}

// 1. MIDDLEWARE de autenticación y autorización por rol (valida sesión y rol real en MySQL)

function requiereRol(rolRequerido) {
    const objetivo = String(rolRequerido || 'administrador').trim().toLowerCase();

    return async (req, res, next) => {
        if (!req.session || !req.session.usuario) {
            if (req.xhr || String(req.headers.accept || '').includes('application/json')) {
                return res.status(401).json({ ok: false, mensaje: 'Debes iniciar sesión para continuar.' });
            }
            return res.redirect('/login');
        }

        const sesionActual = req.session.usuario;
        let rolVerificado = esRolAdministrador(sesionActual) ? 'administrador' : 'cliente';

        // Verificar propiedad y rol real directamente contra la tabla clientes de MySQL
        if (sesionActual.id_cliente || sesionActual.correo) {
            try {
                const [filas] = sesionActual.id_cliente
                    ? await pool.query('SELECT id_cliente, nombre, correo, rol FROM clientes WHERE id_cliente = ? LIMIT 1', [Number(sesionActual.id_cliente)])
                    : await pool.query('SELECT id_cliente, nombre, correo, rol FROM clientes WHERE LOWER(correo) = ? LIMIT 1', [String(sesionActual.correo).trim().toLowerCase()]);

                if (filas && filas.length > 0) {
                    const usuarioBD = filas[0];
                    rolVerificado = esRolAdministrador(usuarioBD) ? 'administrador' : 'cliente';
                    req.session.usuario.rol = rolVerificado;
                    req.session.usuario.es_admin = rolVerificado === 'administrador';

                    if (usuarioBD.nombre && String(usuarioBD.nombre).trim()) {
                        const nombreReal = String(usuarioBD.nombre).trim();
                        req.session.usuario.nombre = nombreReal;
                        req.session.usuario.nombreCompleto = nombreReal;
                    }
                } else {
                    rolVerificado = 'cliente';
                    req.session.usuario.rol = 'cliente';
                    req.session.usuario.es_admin = false;
                }
            } catch (errBD) {
                // Mantener validación en memoria si hay intermitencia temporal en BD
            }
        }

        if (rolVerificado !== objetivo) {
            req.session.usuario.rol = rolVerificado;
            req.session.usuario.es_admin = false;
            return req.session.save(() => {
                if (req.xhr || String(req.headers.accept || '').includes('application/json')) {
                    return res.status(403).json({ ok: false, mensaje: 'Acceso denegado: permisos insuficientes.' });
                }
                res.redirect('/menu?acceso=restringido');
            });
        }

        next();
    };
}

const verificarAdministrador = requiereRol('administrador');

// Aplicar protección estricta a todas las rutas y subrutas administrativas (/dashboard, /dashboard/*, /opciones-sistema)
router.use(['/dashboard', '/opciones-sistema'], verificarAdministrador);

function renderizarDashboardSeguro(res, datos) {
    res.render('dashboard', datos, (err, html) => {
        if (err) {
            console.error('[Dashboard] Error al renderizar la vista dashboard:', err.message);
            return res.status(500).send('Error al cargar la vista del panel administrativo.');
        }
        res.send(html);
    });
}

// 2. Panel de control principal (Métricas analíticas - Solo Administrador)

router.get(['/dashboard', '/opciones-sistema'], async (req, res) => {

    try {
        // Ejecutar en paralelo las consultas analíticas y operativas del script SQL
        const [
            [bajoStock],
            [proximosAVencer],
            [ventasPorDia],
            [ventasHoyRows],
            [platoEstrellaRows],
            [pedidosReales],
            [proveedoresCompras],
            [empleados],
            [resumenInventarioRows],
            [catalogoProductos],
            [listaClientes]
        ] = await Promise.all([
            // Consulta 4: Productos con bajo stock (<10)
            pool.query('SELECT nombre, stock FROM productos WHERE stock < 10 ORDER BY stock ASC'),

            // Consulta 5: Insumos perecederos próximos a vencer (en los próximos 30 días)
            pool.query(`
                SELECT nombre, fecha_vencimiento
                FROM productos
                WHERE fecha_vencimiento BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)
                ORDER BY fecha_vencimiento ASC
            `),

            // Consulta 6: Total de ventas por día
            pool.query(`
                SELECT DATE(fecha) AS dia, SUM(total) AS total_dia
                FROM ventas
                GROUP BY DATE(fecha)
                ORDER BY dia DESC
            `),

            // Total real vendido únicamente en la fecha actual (CURDATE())
            pool.query(`
                SELECT COALESCE(SUM(total), 0) AS total_hoy
                FROM ventas
                WHERE DATE(fecha) = CURDATE()
                  AND COALESCE(estado, '') <> 'Cancelado'
            `),

            // Consulta 11: El plato más vendido (El plato estrella de Mamá Luz)
            pool.query(`
                SELECT p.nombre AS plato_estrella, SUM(dv.cantidad) AS total_vendido
                FROM detalle_venta dv
                JOIN productos p ON dv.id_productos = p.id_productos
                GROUP BY p.id_productos, p.nombre
                ORDER BY total_vendido DESC
                LIMIT 1
            `),

            // Consultas 7, 8, 9 y 16: Ventas reales con número de orden, cliente, atención, método/estado y detalle
            pool.query(`
                SELECT
                    v.id_venta,
                    COALESCE(v.numero_orden, CONCAT('#', v.id_venta)) AS orden,
                    COALESCE(v.numero_orden, CONCAT('#', v.id_venta)) AS numero_orden,
                    v.fecha,
                    COALESCE(
                        NULLIF(TRIM(v.cliente_ocasional), ''),
                        NULLIF(TRIM(c.nombre), ''),
                        'Cliente Web'
                    ) AS cliente,
                    COALESCE(e.nombre, 'Ana Bahos') AS mesero,
                    COALESCE(e.nombre, 'Ana Bahos') AS atencion,
                    COALESCE(v.metodo_pago, 'Efectivo') AS metodo_pago,
                    COALESCE(v.estado, 'En cocina') AS estado,
                    COALESCE(
                        GROUP_CONCAT(CONCAT(dv.cantidad, 'x ', p.nombre) SEPARATOR ' + '),
                        'Sin detalle'
                    ) AS detalle,
                    v.total
                FROM ventas v
                LEFT JOIN clientes c ON v.id_cliente = c.id_cliente
                LEFT JOIN empleados e ON v.id_empleado = e.id_empleado
                LEFT JOIN detalle_venta dv ON v.id_venta = dv.id_venta
                LEFT JOIN productos p ON dv.id_productos = p.id_productos
                GROUP BY
                    v.id_venta,
                    v.numero_orden,
                    v.fecha,
                    c.nombre,
                    v.cliente_ocasional,
                    e.nombre,
                    v.metodo_pago,
                    v.estado,
                    v.total
                ORDER BY v.id_venta DESC
                LIMIT 20
            `),

            // Consulta 12: Proveedores y total comprado en insumos
            pool.query(`
                SELECT
                    pr.id_proveedores,
                    pr.nombre AS proveedor,
                    pr.telefono,
                    pr.direccion,
                    COALESCE(SUM(c.total), 0) AS total_comprado
                FROM proveedores pr
                LEFT JOIN compras c ON pr.id_proveedores = c.id_proveedores
                GROUP BY pr.id_proveedores, pr.nombre, pr.telefono, pr.direccion
                ORDER BY total_comprado DESC
            `),

            // Personal registrado en la tabla empleados
            pool.query(`
                SELECT id_empleado, nombre, cargo
                FROM empleados
                ORDER BY id_empleado ASC
            `),

            // Consultas 13 y 14: Total de unidades y valor invertido en inventario
            pool.query(`
                SELECT
                    COALESCE(SUM(stock), 0) AS total_unidades,
                    COALESCE(SUM(stock * precio_compra), 0) AS valor_inventario
                FROM productos
            `),

            // Listado completo de productos con categoría y proveedor
            pool.query(`
                SELECT
                    p.id_productos,
                    p.nombre,
                    c.nombre AS categoria,
                    p.precio_compra,
                    p.precio_venta,
                    p.stock,
                    p.fecha_vencimiento,
                    COALESCE(pr.nombre, 'Sin proveedor') AS proveedor
                FROM productos p
                JOIN categoria c ON p.id_categoria = c.id_categoria
                LEFT JOIN proveedores pr ON p.id_proveedores = pr.id_proveedores
                ORDER BY p.id_productos ASC
            `),

            // Listado completo de clientes registrados (sin password_hash ni datos sensibles)
            pool.query(`
                SELECT id_cliente, nombre, telefono, correo, rol
                FROM clientes
                ORDER BY id_cliente ASC
            `)
        ]);

        const bajoStockFormateado = Array.isArray(bajoStock)
            ? bajoStock.map(item => ({ ...item, stock: Number(item.stock) }))
            : [];

        const proximosAVencerFormateados = Array.isArray(proximosAVencer) ? proximosAVencer : [];

        const ventasPorDiaFormateadas = Array.isArray(ventasPorDia)
            ? ventasPorDia.map(fila => ({
                dia: fila.dia,
                total_dia: Number(fila.total_dia)
            }))
            : [];

        const totalVentasHoy = Array.isArray(ventasHoyRows) && ventasHoyRows.length > 0
            ? Number(ventasHoyRows[0].total_hoy || 0)
            : 0;

        const platoEstrella = Array.isArray(platoEstrellaRows) && platoEstrellaRows.length > 0
            ? {
                nombre: platoEstrellaRows[0].plato_estrella,
                totalVendido: Number(platoEstrellaRows[0].total_vendido)
            }
            : {
                nombre: 'Sin ventas registradas',
                totalVendido: 0
            };

        const pedidosFormateados = Array.isArray(pedidosReales)
            ? pedidosReales.map(item => ({
                ...item,
                orden: item.orden || item.numero_orden || `#${item.id_venta}`,
                numero_orden: item.numero_orden || item.orden || `#${item.id_venta}`,
                total: Number(item.total || 0)
            }))
            : [];

        const proveedoresFormateados = Array.isArray(proveedoresCompras)
            ? proveedoresCompras.map(item => ({
                ...item,
                total_comprado: Number(item.total_comprado || 0)
            }))
            : [];

        const empleadosFormateados = Array.isArray(empleados) ? empleados : [];

        const resumenInventario = Array.isArray(resumenInventarioRows) && resumenInventarioRows.length > 0
            ? {
                total_unidades: Number(resumenInventarioRows[0].total_unidades || 0),
                valor_inventario: Number(resumenInventarioRows[0].valor_inventario || 0)
            }
            : {
                total_unidades: 0,
                valor_inventario: 0
            };

        const catalogoProductosFormateado = Array.isArray(catalogoProductos)
            ? catalogoProductos.map(item => ({
                ...item,
                precio_compra: Number(item.precio_compra || 0),
                precio_venta: Number(item.precio_venta || 0),
                stock: Number(item.stock || 0)
            }))
            : [];

        const listaClientesFormateada = Array.isArray(listaClientes) ? listaClientes : [];

        const metricasAnaliticas = {
            bajoStock: bajoStockFormateado,
            totalBajoStock: bajoStockFormateado.length,
            proximosAVencer: proximosAVencerFormateados,
            totalProximosAVencer: proximosAVencerFormateados.length,
            ventasPorDia: ventasPorDiaFormateadas,
            totalVentasHoy,
            platoEstrella,
            proveedoresCompras: proveedoresFormateados,
            empleados: empleadosFormateados,
            resumenInventario,
            catalogoProductos: catalogoProductosFormateado,
            listaClientes: listaClientesFormateada
        };

        renderizarDashboardSeguro(res, {
            etiqueta: 'Panel de Control - Comida Típica de Mamá Luz',
            title: 'Panel de Control - Comida Típica de Mamá Luz',
            pedidos: pedidosFormateados,
            metricas: metricasAnaliticas,
            bajoStock: bajoStockFormateado,
            proximosAVencer: proximosAVencerFormateados,
            ventasPorDia: ventasPorDiaFormateadas,
            platoEstrella,
            proveedoresCompras: proveedoresFormateados,
            empleados: empleadosFormateados,
            resumenInventario,
            catalogoProductos: catalogoProductosFormateado,
            listaClientes: listaClientesFormateada,
            usuario: req.session.usuario,
            pagina: 'dashboard'
        });
    } catch (error) {
        console.error('[Dashboard] Error al consultar métricas analíticas en /dashboard:', error.message);

        renderizarDashboardSeguro(res, {
            etiqueta: 'Panel de Control - Comida Típica de Mamá Luz',
            title: 'Panel de Control - Comida Típica de Mamá Luz',
            pedidos: [],
            metricas: {
                bajoStock: [],
                totalBajoStock: 0,
                proximosAVencer: [],
                totalProximosAVencer: 0,
                ventasPorDia: [],
                totalVentasHoy: 0,
                platoEstrella: { nombre: 'No disponible', totalVendido: 0 },
                proveedoresCompras: [],
                empleados: [],
                resumenInventario: { total_unidades: 0, valor_inventario: 0 },
                catalogoProductos: [],
                listaClientes: []
            },
            bajoStock: [],
            proximosAVencer: [],
            ventasPorDia: [],
            platoEstrella: { nombre: 'No disponible', totalVendido: 0 },
            proveedoresCompras: [],
            empleados: [],
            resumenInventario: { total_unidades: 0, valor_inventario: 0 },
            catalogoProductos: [],
            listaClientes: [],
            usuario: req.session.usuario,
            pagina: 'dashboard'
        });
    }
});

// 3. Acción operativa: Actualizar estado de una comanda con validación estricta y auditoría (Solo Administrador)

router.post('/dashboard/actualizar-estado', async (req, res) => {
    const idVenta = Number(req.body?.id_venta || 0);
    const nuevoEstado = String(req.body?.estado || '').trim();
    const estadosValidos = ['En cocina', 'En camino', 'Entregado', 'Cancelado'];

    if (!Number.isInteger(idVenta) || idVenta <= 0 || !estadosValidos.includes(nuevoEstado)) {
        return res.status(400).json({ ok: false, mensaje: 'Parámetros de orden o estado inválidos.' });
    }

    try {
        const [resultado] = await pool.query(
            'UPDATE ventas SET estado = ? WHERE id_venta = ?',
            [nuevoEstado, idVenta]
        );

        if (!resultado || resultado.affectedRows === 0) {
            return res.status(404).json({ ok: false, mensaje: `La orden #${idVenta} no existe.` });
        }

        // Registrar trazabilidad en auditoria_eventos sin datos sensibles
        await pool.query(
            `INSERT INTO auditoria_eventos (id_cliente, rol_actor, accion, entidad_afectada, id_registro_afectado, detalle_operacion)
             VALUES (?, 'administrador', 'CAMBIO_ESTADO_VENTA', 'ventas', ?, ?)`,
            [
                req.session.usuario?.id_cliente || null,
                idVenta,
                `Orden #${idVenta} actualizada a estado "${nuevoEstado}"`
            ]
        ).catch(() => {});

        return res.json({ ok: true, mensaje: `Orden #${idVenta} actualizada a "${nuevoEstado}".` });
    } catch (error) {
        console.error('[Dashboard] Error al actualizar estado de orden:', error.message);
        return res.status(500).json({ ok: false, mensaje: 'No se pudo actualizar el estado en MySQL.' });
    }
});

// 4. Acción administrativa: Actualizar stock o precio de un producto con validación y auditoría (Solo Administrador)

router.post('/dashboard/actualizar-producto', async (req, res) => {
    const idProducto = Number(req.body?.id_productos || req.body?.id_producto || 0);
    const stockNuevo = Number(req.body?.stock);
    const precioVentaNuevo = Number(req.body?.precio_venta);

    if (
        !Number.isInteger(idProducto) || idProducto <= 0 ||
        !Number.isInteger(stockNuevo) || stockNuevo < 0 ||
        !Number.isFinite(precioVentaNuevo) || precioVentaNuevo < 0
    ) {
        return res.status(400).json({ ok: false, mensaje: 'ID de producto, stock o precio inválido.' });
    }

    try {
        const [resultado] = await pool.query(
            'UPDATE productos SET stock = ?, precio_venta = ? WHERE id_productos = ?',
            [stockNuevo, precioVentaNuevo, idProducto]
        );

        if (!resultado || resultado.affectedRows === 0) {
            return res.status(404).json({ ok: false, mensaje: `El producto #${idProducto} no existe.` });
        }

        await pool.query(
            `INSERT INTO auditoria_eventos (id_cliente, rol_actor, accion, entidad_afectada, id_registro_afectado, detalle_operacion)
             VALUES (?, 'administrador', 'ACTUALIZACION_PRODUCTO', 'productos', ?, ?)`,
            [
                req.session.usuario?.id_cliente || null,
                idProducto,
                `Producto #${idProducto} actualizado (stock=${stockNuevo}, precio_venta=${precioVentaNuevo})`
            ]
        ).catch(() => {});

        return res.json({ ok: true, mensaje: `Producto #${idProducto} actualizado correctamente.` });
    } catch (error) {
        console.error('[Dashboard] Error al actualizar producto:', error.message);
        return res.status(500).json({ ok: false, mensaje: 'No se pudo actualizar el producto en MySQL.' });
    }
});

export default router;