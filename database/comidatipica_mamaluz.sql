DROP DATABASE IF EXISTS comidatipica_mamaluz;
CREATE DATABASE comidatipica_mamaluz CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE comidatipica_mamaluz;


-- =========================================================================
-- 1. ESTRUCTURA PRINCIPAL DEL RESTAURANTE (CATÁLOGO, INVENTARIO Y VENTAS)
-- =========================================================================

CREATE TABLE categoria (
    id_categoria INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL UNIQUE
);


CREATE TABLE proveedores (
    id_proveedores INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    telefono VARCHAR(20) NOT NULL,
    direccion VARCHAR(100) NOT NULL
);


CREATE TABLE productos (
    id_productos INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(200) NOT NULL,
    descripcion TEXT,
    precio_compra DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    precio_venta DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    stock INT NOT NULL DEFAULT 0,
    fecha_vencimiento DATE NOT NULL,
    imagen VARCHAR(255) NOT NULL DEFAULT '/img/logo_mamaluz.jpg',
    id_categoria INT NOT NULL,
    id_proveedores INT NOT NULL,
    CONSTRAINT chk_prod_precio_compra CHECK (precio_compra >= 0),
    CONSTRAINT chk_prod_precio_venta CHECK (precio_venta >= 0),
    CONSTRAINT chk_prod_stock CHECK (stock >= 0),
    FOREIGN KEY (id_categoria) REFERENCES categoria (id_categoria),
    FOREIGN KEY (id_proveedores) REFERENCES proveedores (id_proveedores)
);


CREATE TABLE clientes (
    id_cliente INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    telefono VARCHAR(20) NOT NULL,
    ciudad VARCHAR(80) NOT NULL DEFAULT 'Popayán, Cauca',
    barrio_vereda VARCHAR(80) DEFAULT NULL,
    direccion VARCHAR(150) NOT NULL,
    referencia VARCHAR(150) DEFAULT NULL,
    correo VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    rol ENUM('cliente', 'administrador') NOT NULL DEFAULT 'cliente',
    foto_url TEXT DEFAULT NULL,
    modalidad_preferida ENUM('DOMICILIO', 'LLEVAR', 'MESA') NOT NULL DEFAULT 'DOMICILIO',
    notas TEXT DEFAULT NULL,
    notif_correo TINYINT(1) NOT NULL DEFAULT 1,
    notif_whatsapp TINYINT(1) NOT NULL DEFAULT 1,
    autocompletar_pedido TINYINT(1) NOT NULL DEFAULT 1,
    modo_oscuro TINYINT(1) NOT NULL DEFAULT 0,
    fecha_registro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_cliente_hash_no_vacio CHECK (CHAR_LENGTH(password_hash) >= 20)
);


CREATE TABLE empleados (
    id_empleado INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    cargo VARCHAR(50) NOT NULL
);


CREATE TABLE ventas (
    id_venta INT AUTO_INCREMENT PRIMARY KEY,
    numero_orden VARCHAR(20) UNIQUE DEFAULT NULL,
    fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    id_cliente INT DEFAULT NULL,
    cliente_ocasional VARCHAR(100) NOT NULL DEFAULT 'Cliente Web',
    telefono_entrega VARCHAR(20) DEFAULT NULL,
    direccion_entrega VARCHAR(150) DEFAULT NULL,
    modalidad_entrega ENUM('DOMICILIO', 'LLEVAR', 'MESA') NOT NULL DEFAULT 'DOMICILIO',
    codigo_cupon VARCHAR(30) DEFAULT NULL,
    descuento DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    id_empleado INT NOT NULL DEFAULT 1,
    metodo_pago VARCHAR(40) NOT NULL DEFAULT 'Efectivo',
    estado ENUM('En cocina', 'En camino', 'Entregado', 'Cancelado') NOT NULL DEFAULT 'En cocina',
    observaciones TEXT DEFAULT NULL,
    total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    CONSTRAINT chk_venta_descuento CHECK (descuento >= 0),
    CONSTRAINT chk_venta_total CHECK (total >= 0),
    FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente) ON DELETE SET NULL,
    FOREIGN KEY (id_empleado) REFERENCES empleados (id_empleado)
);


CREATE TABLE detalle_venta (
    id_detalle INT AUTO_INCREMENT PRIMARY KEY,
    id_venta INT NOT NULL,
    id_productos INT NOT NULL,
    cantidad INT NOT NULL,
    precio DECIMAL(10,2) NOT NULL,
    personalizacion VARCHAR(150) DEFAULT NULL,
    CONSTRAINT chk_det_venta_cantidad CHECK (cantidad > 0),
    CONSTRAINT chk_det_venta_precio CHECK (precio >= 0),
    FOREIGN KEY (id_venta) REFERENCES ventas (id_venta) ON DELETE CASCADE,
    FOREIGN KEY (id_productos) REFERENCES productos (id_productos)
);


CREATE TABLE compras (
    id_compra INT AUTO_INCREMENT PRIMARY KEY,
    fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    id_proveedores INT NOT NULL,
    total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    CONSTRAINT chk_compra_total CHECK (total >= 0),
    FOREIGN KEY (id_proveedores) REFERENCES proveedores (id_proveedores)
);


CREATE TABLE detalle_compra (
    id_detalle INT AUTO_INCREMENT PRIMARY KEY,
    id_compra INT NOT NULL,
    id_productos INT NOT NULL,
    cantidad INT NOT NULL,
    precio DECIMAL(10,2) NOT NULL,
    CONSTRAINT chk_det_compra_cantidad CHECK (cantidad > 0),
    CONSTRAINT chk_det_compra_precio CHECK (precio >= 0),
    FOREIGN KEY (id_compra) REFERENCES compras (id_compra) ON DELETE CASCADE,
    FOREIGN KEY (id_productos) REFERENCES productos (id_productos)
);


-- =========================================================================
-- 2. MÓDULOS DE EXPERIENCIA DEL CLIENTE (FAVORITOS, CUPONES, BÚSQUEDAS Y NOTIFICACIONES)
-- =========================================================================

CREATE TABLE favoritos_cliente (
    id_favorito INT AUTO_INCREMENT PRIMARY KEY,
    id_cliente INT NOT NULL,
    id_productos INT NOT NULL,
    fecha_agregado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_cliente_producto (id_cliente, id_productos),
    FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente) ON DELETE CASCADE,
    FOREIGN KEY (id_productos) REFERENCES productos (id_productos) ON DELETE CASCADE
);


CREATE TABLE promociones (
    id_promocion INT AUTO_INCREMENT PRIMARY KEY,
    titulo VARCHAR(120) NOT NULL,
    descripcion TEXT,
    codigo VARCHAR(30) UNIQUE NOT NULL,
    tipo ENUM('PORCENTAJE', 'MONTO_FIJO', 'ENVIO_GRATIS') NOT NULL DEFAULT 'PORCENTAJE',
    valor DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    minimo_compra DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    activa TINYINT(1) NOT NULL DEFAULT 1,
    fecha_vencimiento DATE DEFAULT NULL,
    CONSTRAINT chk_promo_valor CHECK (valor >= 0),
    CONSTRAINT chk_promo_minimo CHECK (minimo_compra >= 0)
);


CREATE TABLE busquedas_guardadas (
    id_busqueda INT AUTO_INCREMENT PRIMARY KEY,
    id_cliente INT NOT NULL,
    termino VARCHAR(100) NOT NULL,
    fecha_guardado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_cliente_termino (id_cliente, termino),
    FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente) ON DELETE CASCADE
);


CREATE TABLE notificaciones (
    id_notificacion INT AUTO_INCREMENT PRIMARY KEY,
    id_cliente INT NOT NULL,
    tipo VARCHAR(80) NOT NULL,
    texto TEXT NOT NULL,
    enlace VARCHAR(120) NOT NULL DEFAULT '/menu',
    leida TINYINT(1) NOT NULL DEFAULT 0,
    fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente) ON DELETE CASCADE
);


-- =========================================================================
-- 3. EXTENSIÓN PROYECTO: PROYECCIÓN & FUTURO (AGROTURISMO, CABAÑAS Y PECUARIA)
-- =========================================================================

CREATE TABLE servicios_agroturismo (
    id_servicio INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    modulo ENUM('HOSPEDAJE', 'RECORRIDOS', 'PECUARIA') NOT NULL,
    descripcion TEXT,
    tarifa DECIMAL(10,2) NOT NULL,
    unidad_cobro VARCHAR(50) NOT NULL DEFAULT 'por persona',
    capacidad_maxima INT NOT NULL DEFAULT 10,
    imagen VARCHAR(255) NOT NULL DEFAULT '/img2/paisaje_1.jpeg',
    disponible TINYINT(1) NOT NULL DEFAULT 1,
    CONSTRAINT chk_agro_tarifa CHECK (tarifa >= 0),
    CONSTRAINT chk_agro_capacidad CHECK (capacidad_maxima > 0)
);


CREATE TABLE reservas_agroturismo (
    id_reserva INT AUTO_INCREMENT PRIMARY KEY,
    codigo_reserva VARCHAR(20) UNIQUE DEFAULT NULL,
    id_cliente INT DEFAULT NULL,
    nombre_visitante VARCHAR(100) NOT NULL,
    telefono_visitante VARCHAR(20) NOT NULL,
    id_servicio INT NOT NULL,
    fecha_inicio DATE NOT NULL,
    fecha_fin DATE DEFAULT NULL,
    cantidad_personas INT NOT NULL DEFAULT 1,
    total DECIMAL(10,2) NOT NULL,
    estado ENUM('Pendiente', 'Confirmada', 'Completada', 'Cancelada') NOT NULL DEFAULT 'Confirmada',
    observaciones TEXT DEFAULT NULL,
    fecha_creacion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_reserva_personas CHECK (cantidad_personas > 0),
    CONSTRAINT chk_reserva_total CHECK (total >= 0),
    FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente) ON DELETE SET NULL,
    FOREIGN KEY (id_servicio) REFERENCES servicios_agroturismo (id_servicio)
);


CREATE TABLE mensajes_contacto (
    id_mensaje INT AUTO_INCREMENT PRIMARY KEY,
    nombre_completo VARCHAR(100) NOT NULL,
    correo VARCHAR(120) NOT NULL,
    telefono VARCHAR(20) NOT NULL,
    tipo_solicitud VARCHAR(50) NOT NULL DEFAULT 'Consulta',
    asunto VARCHAR(150) NOT NULL,
    mensaje TEXT NOT NULL,
    estado ENUM('Pendiente', 'En revisión', 'Respondido') NOT NULL DEFAULT 'Pendiente',
    fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);


-- =========================================================================
-- 4. CONFIDENCIALIDAD Y TRAZABILIDAD: AUDITORÍA DE ACCESOS Y VENTAS
-- =========================================================================

CREATE TABLE auditoria_eventos (
    id_auditoria INT AUTO_INCREMENT PRIMARY KEY,
    id_cliente INT DEFAULT NULL,
    id_empleado INT DEFAULT NULL,
    rol_actor VARCHAR(30) NOT NULL DEFAULT 'cliente',
    accion VARCHAR(80) NOT NULL,
    entidad_afectada VARCHAR(60) NOT NULL,
    id_registro_afectado INT DEFAULT NULL,
    detalle_operacion VARCHAR(255) DEFAULT NULL,
    fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente) ON DELETE SET NULL,
    FOREIGN KEY (id_empleado) REFERENCES empleados (id_empleado) ON DELETE SET NULL
);


-- =========================================================================
-- 5. DISPONIBILIDAD: ÍNDICES DE RENDIMIENTO PARA CONSULTAS FRECUENTES
-- =========================================================================

CREATE INDEX idx_productos_categoria ON productos (id_categoria);
CREATE INDEX idx_productos_vencimiento ON productos (fecha_vencimiento);
CREATE INDEX idx_productos_stock ON productos (stock);

CREATE INDEX idx_clientes_correo ON clientes (correo);
CREATE INDEX idx_clientes_rol ON clientes (rol);

CREATE INDEX idx_ventas_fecha ON ventas (fecha);
CREATE INDEX idx_ventas_cliente ON ventas (id_cliente);
CREATE INDEX idx_ventas_estado ON ventas (estado);

CREATE INDEX idx_notificaciones_cliente_leida ON notificaciones (id_cliente, leida);
CREATE INDEX idx_auditoria_fecha ON auditoria_eventos (fecha);


-- =========================================================================
-- 6. TRIGGERS AUTOMÁTICOS DE INVENTARIO, TOTALES, NUMERACIÓN Y AUDITORÍA
-- =========================================================================

DELIMITER //

-- Valida disponibilidad de stock y descuenta automáticamente al registrar cada plato vendido
CREATE TRIGGER trg_descontar_stock_venta
BEFORE INSERT ON detalle_venta
FOR EACH ROW
BEGIN
    DECLARE v_stock_actual INT;
    SELECT stock INTO v_stock_actual
    FROM productos
    WHERE id_productos = NEW.id_productos
    FOR UPDATE;

    IF v_stock_actual IS NULL OR v_stock_actual < NEW.cantidad THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Stock insuficiente para completar la venta del producto seleccionado.';
    END IF;

    UPDATE productos
    SET stock = stock - NEW.cantidad
    WHERE id_productos = NEW.id_productos;
END//

-- Recalcula automáticamente el total de la venta para asegurar coincidencia exacta con detalle_venta
CREATE TRIGGER trg_recalcular_total_venta
AFTER INSERT ON detalle_venta
FOR EACH ROW
BEGIN
    UPDATE ventas
    SET total = GREATEST(
        (SELECT COALESCE(SUM(cantidad * precio), 0) FROM detalle_venta WHERE id_venta = NEW.id_venta) - descuento,
        0
    )
    WHERE id_venta = NEW.id_venta;
END//

-- Revierte automáticamente el stock si una orden pasa a estado 'Cancelado'
CREATE TRIGGER trg_restaurar_stock_cancelacion
AFTER UPDATE ON ventas
FOR EACH ROW
BEGIN
    IF OLD.estado <> 'Cancelado' AND NEW.estado = 'Cancelado' THEN
        UPDATE productos p
        JOIN detalle_venta dv ON dv.id_productos = p.id_productos
        SET p.stock = p.stock + dv.cantidad
        WHERE dv.id_venta = NEW.id_venta;
    END IF;
END//

-- Suma stock automáticamente al registrar una compra a proveedor
CREATE TRIGGER trg_sumar_stock_compra
AFTER INSERT ON detalle_compra
FOR EACH ROW
BEGIN
    UPDATE productos
    SET stock = stock + NEW.cantidad
    WHERE id_productos = NEW.id_productos;
END//

-- Recalcula automáticamente el total de la compra para asegurar coincidencia exacta con detalle_compra
CREATE TRIGGER trg_recalcular_total_compra
AFTER INSERT ON detalle_compra
FOR EACH ROW
BEGIN
    UPDATE compras
    SET total = (SELECT COALESCE(SUM(cantidad * precio), 0) FROM detalle_compra WHERE id_compra = NEW.id_compra)
    WHERE id_compra = NEW.id_compra;
END//

-- Genera automáticamente numero_orden (#id_venta) sincronizado con AUTO_INCREMENT si se inserta nulo
CREATE TRIGGER trg_generar_numero_orden
BEFORE INSERT ON ventas
FOR EACH ROW
BEGIN
    DECLARE siguiente_id BIGINT;
    IF NEW.numero_orden IS NULL OR NEW.numero_orden = '' THEN
        IF NEW.id_venta IS NOT NULL AND NEW.id_venta > 0 THEN
            SET siguiente_id = NEW.id_venta;
        ELSE
            SELECT AUTO_INCREMENT INTO siguiente_id
            FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ventas';

            IF siguiente_id IS NULL THEN
                SELECT COALESCE(MAX(id_venta), 0) + 1 INTO siguiente_id FROM ventas;
            END IF;
        END IF;
        SET NEW.numero_orden = CONCAT('#', siguiente_id);
    END IF;
END//

-- Registra auditoría por cada venta creada (sin almacenar contraseñas ni datos sensibles)
CREATE TRIGGER trg_auditar_nueva_venta
AFTER INSERT ON ventas
FOR EACH ROW
BEGIN
    INSERT INTO auditoria_eventos (id_cliente, id_empleado, rol_actor, accion, entidad_afectada, id_registro_afectado, detalle_operacion)
    VALUES (
        NEW.id_cliente,
        NEW.id_empleado,
        IF(NEW.id_cliente IS NULL, 'empleado', 'cliente'),
        'REGISTRO_VENTA',
        'ventas',
        NEW.id_venta,
        CONCAT('Orden ', NEW.numero_orden, ' registrada (', NEW.modalidad_entrega, ' / ', NEW.metodo_pago, ')')
    );
END//

DELIMITER ;


-- =========================================================================
-- 7. ALIMENTACIÓN INICIAL DE LA BASE DE DATOS (INSERT INTO)
-- =========================================================================

-- 1. Tabla Categoria
INSERT INTO categoria (id_categoria, nombre) VALUES
(1, 'Combos & Menús'),
(2, 'Bebidas Calientes'),
(3, 'Fogón Tradicional'),
(4, 'Amasijos'),
(5, 'Adicionales'),
(6, 'Postres & Dulces'),
(7, 'Bebidas Frías');


-- 2. Tabla Proveedores
INSERT INTO proveedores (id_proveedores, nombre, telefono, direccion) VALUES
(1, 'Distribuidora de Carnes Galicia', '543-4539', 'Plaza de Mercado Barrio Galicia Local 4'),
(2, 'Placita Campesina La Quinta', '773-9367', 'Bodega El Empedrado'),
(3, 'Quesera del Paisa', '565-1345', 'Carrera 6 No. 31-45'),
(4, 'Distribuidora de Bebidas Bolivar', '349-2485', 'Zona Barrio Bolivar');


-- 3. Tabla Clientes (Separa 'administrador' vs 'cliente' con foto_url permanente en /img3/ y notas reales)
-- Nota: '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi' = 'password'
--       '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy' = '1234'
INSERT INTO clientes (id_cliente, nombre, telefono, ciudad, barrio_vereda, direccion, referencia, correo, password_hash, rol, foto_url, modalidad_preferida, notas) VALUES
(1, 'Pedro Sanchez', '555-7172', 'Popayán, Cauca', 'El Empedrado', 'Calle 5 No 23-15', 'Frente a la panadería', 'pedro.sanchez@correo.com', '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'cliente', NULL, 'DOMICILIO', NULL),
(2, 'Andrés Satizabal', '555-4521', 'Popayán, Cauca', 'Bolívar', 'Calle 09 #11-93', 'Cerca al parque', 'andres.satizabal@correo.com', '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'cliente', NULL, 'DOMICILIO', NULL),
(3, 'María Delgado', '555-8899', 'Popayán, Cauca', 'Campamento', 'Av. Panamericana No. 6N-78', 'Edificio esquinero', 'maria.delgado@correo.com', '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'cliente', NULL, 'LLEVAR', NULL),
(4, 'Administrador Mamá Luz', '3138469629', 'Popayán, Cauca', 'Yambitará', 'Carrera 6 # 31N-144', 'Sede Principal', 'admin@mamaluz.com', '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'administrador', '/img3/admin_perfil.jpg', 'MESA', 'Administración general y supervisión de cocina y pedidos.'),
(5, 'René Corrales', '555-7645', 'Popayán, Cauca', 'Centro', 'Calle 4, Centro, Popayán, Cauca', 'A dos cuadras del Parque Caldas', 'jesus.corrales1@correo.com', '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'cliente', NULL, 'DOMICILIO', NULL),
(6, 'Liliana', '3227391583', 'Popayán, Cauca', 'Centro', 'Calle 4', 'Frente al parque', 'cliente@correo.com', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'cliente', '/img3/cliente_perfil.jpeg', 'DOMICILIO', 'Trucha frita bien crocante, patacones con poca sal y salsa de ajo aparte.');


-- 4. Tabla Empleados
INSERT INTO empleados (id_empleado, nombre, cargo) VALUES
(1, 'Ana Bahos', 'Chef Principal'),
(2, 'Armando Perez', 'Mesero'),
(3, 'Mercedes Medina', 'Cajera'),
(4, 'Claudia Martínez', 'Auxiliar de Cocina');


-- 5. Tabla Productos (Con stock > 0 y fechas próximas a vencer para KPIs del Dashboard)
INSERT INTO productos (id_productos, nombre, descripcion, precio_compra, precio_venta, stock, fecha_vencimiento, imagen, id_categoria, id_proveedores) VALUES
(1, 'Plato Ejecutivo de Páramo (Sango o Mote + Carne Frita/Sudada con Papa Sancochada/Sudada + Porción de arroz + Bebida)', 'Plato ejecutivo tradicional de páramo', 7000.00, 16000.00, 31, '2026-12-31', '/img/plato_ejecutivo.jpg', 1, 1),
(2, 'Combo Familiar del Fogón (3 Caldos Paramunos + 3 Porciones de arroz + Oyucos + Papa Frita + 3 Bebidas)', 'Combo familiar de fogón tradicional', 18000.00, 42000.00, 20, '2026-12-31', '/img/combo_familiar.jpg', 1, 1),
(3, 'Pescado Campesino Páramo (1 Trucha arcoiris frita + 1 Porcion de arroz + Papa Sancochada + 1 Bebida + Ensalada)', 'Trucha arcoiris frita con acompañamientos campesinos', 9500.00, 20000.00, 25, '2026-12-31', '/img/trucha_frita.jpg', 1, 2),
(4, 'Café de Origen de Montaña + Pan de Maíz Tradicional', 'Café de montaña recién colado con pan de maíz', 3000.00, 8000.00, 40, '2026-12-31', '/img/cafe_origen.jpg', 2, 2),
(5, 'Agua de Panela Caliente de Páramo con Queso Campesino', 'Agua de panela caliente con porción de queso campesino', 3200.00, 8500.00, 43, '2026-12-31', '/img/agua_panela.jpg', 2, 3),
(6, 'Sango de Páramo con Papa Guata, Papa Amarilla, Habas, Coles, Hoyucos y Carne de Res', 'Sango tradicional de páramo con ingredientes de la huerta y res', 5000.00, 12500.00, 10, '2026-12-10', '/img/sango.jpg', 3, 1),
(7, 'Plato de Mote Tradicional con Papa Guata, Papa Amarilla y Carne de Cerdo', 'Mote tradicional con papas de páramo y carne de cerdo', 4200.00, 10000.00, 35, '2026-12-31', '/img/mote.jpg', 3, 1),
(8, 'Caldo Páramuno de Papa Guata Colorada, Cebolla y Gallina Criolla', 'Caldo tradicional con papa guata colorada y gallina criolla', 4500.00, 11000.00, 7, '2026-12-15', '/img/caldo_paramuno.jpg', 3, 1),
(9, 'Pan de Maíz Tradicional de Fogón (x2)', 'Dos panes de maíz horneados al estilo tradicional', 1800.00, 4500.00, 50, '2026-12-31', '/img/pan_maiz.jpg', 4, 2),
(10, 'Masa de Maíz Asada con Cuajada Fresca (x2)', 'Dos masas asadas acompañadas de cuajada fresca', 1600.00, 4000.00, 50, '2026-12-31', '/img/masa_maiz.jpg', 4, 3),
(11, 'Hojaldra (x2)', 'Dos hojaldras crocantes de la casa', 1500.00, 4000.00, 45, '2026-12-31', '/img/hojaldra.jpg', 4, 2),
(12, '2 Pandebonos y 2 Almojábanas de la Casa', 'Combinación de pandebonos y almojábanas recién horneados', 2600.00, 6500.00, 40, '2026-12-31', '/img/pandebonos_almojabanas.jpg', 4, 3),
(13, 'Empanadas de Pipián Payanesas con Ají de Maní (x7)', 'Siete empanadas de pipián con ají artesanal de maní', 2500.00, 6000.00, 45, '2026-12-31', '/img/empanadas_pipian.jpg', 4, 2),
(14, 'Porción Extra de Cuajada Fresca o Queso Campesino', 'Porción adicional de cuajada fresca o queso campesino', 1400.00, 3500.00, 9, '2026-12-05', '/img/cuajada.jpg', 5, 3),
(15, 'Porción de Ají de Maní Artesanal', 'Ají de maní preparado en casa', 600.00, 1500.00, 60, '2026-12-31', '/img/aji_mani.jpg', 5, 2),
(16, 'Mermelada de Mortiño', 'Mermelada artesanal de mortiño del páramo', 2800.00, 7000.00, 25, '2026-12-31', '/img/dulce_mortino.jpg', 6, 2),
(17, 'Mermelada de Fresa', 'Mermelada artesanal de fresa', 2800.00, 7000.00, 25, '2026-12-31', '/img/dulce_fresa.jpg', 6, 2),
(18, 'Torta Casera Artesanal de la Abuela', 'Porción de torta casera tradicional', 3000.00, 7500.00, 20, '2026-12-31', '/img/torta_abuela.jpg', 6, 3),
(19, 'Manjar Blanco (x1)', 'Manjar blanco artesanal (Cortado o Liso)', 6500.00, 15000.00, 26, '2026-12-31', '/img/manjar_blanco.jpg', 6, 3),
(20, 'Helado Artesanal de Paila de Mortiño o Fresa', 'Helado batido en paila de mortiño o fresa', 2500.00, 6500.00, 30, '2026-12-31', '/img/helado_paila.jpg', 7, 2),
(21, 'Sorbete Frío de Fresa/Mortiño Cosechada con Leche Fresca', 'Sorbete con fruta cosechada y leche fresca', 2800.00, 7000.00, 30, '2026-12-31', '/img/sorbete.jpg', 7, 3),
(22, 'Jugo Frío de Mortiño o Fresa', 'Jugo natural frío de mortiño o fresa', 2200.00, 6000.00, 35, '2026-12-31', '/img/jugo.jpg', 7, 2);


-- 6. Tabla Ventas (Incluye ventas históricas y venta reciente de cliente@correo.com [id_cliente = 6])
INSERT INTO ventas (id_venta, numero_orden, fecha, id_cliente, cliente_ocasional, telefono_entrega, direccion_entrega, modalidad_entrega, id_empleado, metodo_pago, estado, observaciones, total) VALUES
(1, '#1', '2026-05-23 19:00:00', 1, 'Pedro Sanchez', '555-7172', 'Calle 5 No 23-15', 'DOMICILIO', 2, 'Efectivo', 'Entregado', NULL, 28500.00),
(2, '#2', '2026-05-24 12:30:00', 2, 'Andrés Satizabal', '555-4521', 'Calle 09 #11-93', 'DOMICILIO', 2, 'Nequi', 'Entregado', NULL, 15000.00),
(3, '#3', '2026-05-24 13:15:00', 3, 'María Delgado', '555-8899', 'Av. Panamericana No. 6N-78', 'LLEVAR', 2, 'Daviplata', 'Entregado', NULL, 8500.00),
(4, '#4', '2026-05-24 15:10:00', 5, 'René Corrales', '555-7645', 'Calle 4, Centro, Popayán, Cauca', 'DOMICILIO', 3, 'Efectivo', 'Entregado', NULL, 17000.00),
(5, '#5', '2026-11-29 13:30:00', 6, 'Liliana', '3227391583', 'Calle 4, Centro, Popayán, Cauca', 'DOMICILIO', 1, 'Nequi', 'En cocina', 'Trucha frita bien crocante, patacones con poca sal y salsa de ajo aparte.', 16000.00);


-- 7. Tabla Detalle de Venta (El Trigger valida y descuenta el stock dejando producto 6 en 9 unidades)
INSERT INTO detalle_venta (id_venta, id_productos, cantidad, precio, personalizacion) VALUES
(1, 6, 1, 12500.00, 'Bien caliente'),
(1, 1, 1, 16000.00, 'Sango + Carne Sudada'),
(2, 19, 1, 15000.00, 'Cortado tradicional'),
(3, 5, 1, 8500.00, 'Con queso campesino extra'),
(4, 5, 2, 8500.00, 'Para entrega a domicilio'),
(5, 1, 1, 16000.00, 'Con sango y carne sudada');


-- 8. Tabla Compras (Totales exactos según detalle_compra)
INSERT INTO compras (id_compra, fecha, id_proveedores, total) VALUES
(1, '2026-05-10 08:30:00', 1, 210000.00),
(2, '2026-05-12 09:15:00', 2, 120000.00),
(3, '2026-05-15 08:45:00', 3, 100000.00),
(4, '2026-05-16 09:30:00', 4, 80000.00);


-- 9. Tabla Detalle de Compra (Se suspende temporalmente trg_sumar_stock_compra durante la carga histórica)
DROP TRIGGER IF EXISTS trg_sumar_stock_compra;

INSERT INTO detalle_compra (id_detalle, id_compra, id_productos, cantidad, precio) VALUES
(1, 1, 1, 30, 7000.00),
(2, 2, 4, 40, 3000.00),
(3, 3, 14, 25, 1400.00),
(4, 3, 19, 10, 6500.00),
(5, 4, 22, 20, 2200.00),
(6, 4, 4, 12, 3000.00);

DELIMITER //
CREATE TRIGGER trg_sumar_stock_compra
AFTER INSERT ON detalle_compra
FOR EACH ROW
BEGIN
    UPDATE productos
    SET stock = stock + NEW.cantidad
    WHERE id_productos = NEW.id_productos;
END//
DELIMITER ;


-- 10. Alimentación de Módulos de Cliente (Favoritos, Promociones, Búsquedas y Notificaciones)
INSERT INTO favoritos_cliente (id_cliente, id_productos) VALUES
(6, 6),
(6, 4),
(5, 1),
(5, 5);

INSERT INTO promociones (titulo, descripcion, codigo, tipo, valor, minimo_compra, activa, fecha_vencimiento) VALUES
('¡15% de Descuento en Caldos Paramunos!', 'Válido todos los fines de semana en pedidos superiores a $30.000.', 'PARAMO15', 'PORCENTAJE', 15.00, 30000.00, 1, '2026-12-31'),
('Combo Familiar con Envío Gratis', 'Pide el Combo Familiar del Fogón y el domicilio en Popayán es totalmente gratis.', 'FOGONGRATIS', 'ENVIO_GRATIS', 0.00, 0.00, 1, '2026-12-31');

INSERT INTO busquedas_guardadas (id_cliente, termino) VALUES
(6, 'Sango de Páramo'),
(6, 'Agua de Panela'),
(6, 'Empanadas de Pipián'),
(6, 'Manjar Blanco');

INSERT INTO notificaciones (id_cliente, tipo, texto, enlace, leida) VALUES
(6, '¡Pedido #5 en Cocina!', 'Tu Plato Ejecutivo de Páramo por $16.000 entró a cocina.', '/menu', 0),
(6, 'Cupón Exclusivo Disponible', 'Usa el código PARAMO15 y obtén 15% de descuento en pedidos superiores a $30.000.', '/promociones', 0),
(6, '¡Bienvenido a Mamá Luz!', 'Gracias por registrarte, Liliana. Disfruta de la verdadera comida de páramo.', '/perfil', 1);


-- 11. Alimentación de Extensión: Proyección & Futuro (Agroturismo, Cabañas y Pecuaria)
INSERT INTO servicios_agroturismo (id_servicio, nombre, modulo, descripcion, tarifa, unidad_cobro, capacidad_maxima, imagen) VALUES
(1, 'Cabaña para una persona', 'HOSPEDAJE', 'Una habitación, baño privado, cocineta y sala en Chuscales (sin alimentación).', 30000.00, 'por noche', 1, '/img2/cabana_una.jpg'),
(2, 'Cabaña para dos personas', 'HOSPEDAJE', 'Dos habitaciones, baño privado, cocineta y sala con vista al páramo (sin alimentación).', 50000.00, 'por noche', 2, '/img2/cabana_dos.jpg'),
(3, 'Cabaña familiar', 'HOSPEDAJE', 'Tres habitaciones, baño privado, cocineta y sala-comedor para grupos familiares (sin alimentación).', 80000.00, 'por noche', 6, '/img2/cabana_familiar.jpg'),
(4, '1. Recorridos rurales', 'RECORRIDOS', 'Caminatas guiadas por fincas, cultivos de papa y fresa, senderos naturales y paisajes de montaña.', 25000.00, 'por persona', 15, '/img2/recorrido_1.jpeg'),
(5, '2. Cosecha campesina de páramo', 'RECORRIDOS', 'Experiencia práctica de recolección de fresas, mortiño y papas nativas en la huerta.', 25000.00, 'por persona', 12, '/img2/cosecha_fresa1.jpeg'),
(6, '3. Experiencia pecuaria y de granja', 'PECUARIA', 'Conocer el ganado bovino, ovino y aves de corral, cuidado animal y recorrido por pastizales.', 25000.00, 'por persona', 10, '/img2/ganado_1.jpg'),
(7, '4. Ordeño tradicional y labores de granja', 'PECUARIA', 'Observar el proceso de extracción de leche, recolección de huevos frescos y elaboración de cuajada.', 25000.00, 'por persona', 8, '/img2/fogon_1.jpeg');

INSERT INTO reservas_agroturismo (codigo_reserva, id_cliente, nombre_visitante, telefono_visitante, id_servicio, fecha_inicio, fecha_fin, cantidad_personas, total, estado) VALUES
('RES-001', 6, 'Liliana', '3227391583', 2, '2026-12-05', '2026-12-07', 2, 100000.00, 'Confirmada'),
('RES-002', 5, 'René Corrales', '555-7645', 6, '2026-12-06', '2026-12-06', 3, 75000.00, 'Confirmada');


-- =========================================================================
-- 8. PROCEDIMIENTO ALMACENADO PARA DEMOSTRAR COMPRA EN VIVO (TRANSACCIÓN)
-- =========================================================================

DELIMITER //

CREATE PROCEDURE sp_registrar_pedido_cliente(
    IN p_id_cliente INT,
    IN p_cliente_nombre VARCHAR(100),
    IN p_telefono VARCHAR(20),
    IN p_direccion VARCHAR(150),
    IN p_modalidad VARCHAR(20),
    IN p_metodo_pago VARCHAR(40),
    IN p_codigo_cupon VARCHAR(30),
    IN p_descuento DECIMAL(10,2),
    IN p_id_producto INT,
    IN p_cantidad INT,
    IN p_personalizacion VARCHAR(150)
)
BEGIN
    DECLARE v_precio DECIMAL(10,2);
    DECLARE v_subtotal DECIMAL(10,2);
    DECLARE v_total DECIMAL(10,2);
    DECLARE v_id_venta INT;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    IF p_cantidad IS NULL OR p_cantidad <= 0 THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'La cantidad solicitada debe ser mayor a cero.';
    END IF;

    START TRANSACTION;

    SELECT precio_venta INTO v_precio
    FROM productos
    WHERE id_productos = p_id_producto
    FOR UPDATE;

    IF v_precio IS NULL THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'El producto seleccionado no existe en el catálogo.';
    END IF;

    SET v_subtotal = v_precio * p_cantidad;
    SET v_total = GREATEST(v_subtotal - COALESCE(p_descuento, 0), 0);

    INSERT INTO ventas (
        id_cliente, cliente_ocasional, telefono_entrega, direccion_entrega,
        modalidad_entrega, codigo_cupon, descuento, id_empleado, metodo_pago, estado, total
    ) VALUES (
        p_id_cliente, p_cliente_nombre, p_telefono, p_direccion,
        p_modalidad, p_codigo_cupon, COALESCE(p_descuento, 0), 1, p_metodo_pago, 'En cocina', v_total
    );

    SET v_id_venta = LAST_INSERT_ID();

    INSERT INTO detalle_venta (id_venta, id_productos, cantidad, precio, personalizacion)
    VALUES (v_id_venta, p_id_producto, p_cantidad, v_precio, p_personalizacion);

    IF p_id_cliente IS NOT NULL THEN
        INSERT INTO notificaciones (id_cliente, tipo, texto, enlace, leida)
        VALUES (
            p_id_cliente,
            CONCAT('¡Pedido #', v_id_venta, ' Confirmado!'),
            CONCAT('Tu orden por $', FORMAT(v_total, 0, 'de_DE'), ' entró a cocina.'),
            '/menu',
            0
        );
    END IF;

    COMMIT;

    SELECT v_id_venta AS id_venta_generada, CONCAT('#', v_id_venta) AS numero_orden, v_total AS total_pagado;
END//

DELIMITER ;


-- =========================================================================
-- 9. INSERCIÓN DE CONSULTAS SQL - QUERYS DE SUSTENTACIÓN Y DASHBOARD
-- =========================================================================

-- 1 Ver todos los productos del menú
SELECT id_productos, nombre, descripcion, precio_venta, stock, fecha_vencimiento, imagen, id_categoria
FROM productos
ORDER BY id_categoria ASC, id_productos ASC;

-- 2 Productos con su categoría
SELECT p.nombre AS plato, c.nombre AS categoria
FROM productos p
JOIN categoria c ON p.id_categoria = c.id_categoria;

-- 3 Productos con proveedor de insumos principal
SELECT p.nombre AS plato, pr.nombre AS proveedor
FROM productos p
JOIN proveedores pr ON p.id_proveedores = pr.id_proveedores;

-- 4 Productos con bajo stock de productos disponibles (<10)
SELECT nombre, stock FROM productos WHERE stock < 10 ORDER BY stock ASC;

-- 5 Insumos perecederos próximos a vencer (en los próximos 30 días)
SELECT nombre, fecha_vencimiento
FROM productos
WHERE fecha_vencimiento BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)
ORDER BY fecha_vencimiento ASC;

-- 6 Total de ventas por día (suma las ventas registradas en cada fecha real y muestra qué órdenes componen ese día)
SELECT
  DATE(v.fecha) AS dia,
  DATE_FORMAT(v.fecha, '%d/%m/%Y') AS fecha_formato,
  COUNT(v.id_venta) AS cantidad_ventas,
  GROUP_CONCAT(CONCAT(COALESCE(v.numero_orden, CONCAT('#', v.id_venta)), ' ($', FORMAT(v.total, 0, 'de_DE'), ')') ORDER BY v.id_venta ASC SEPARATOR ' + ') AS detalle_ordenes_dia,
  SUM(v.total) AS total_dia
FROM ventas v
GROUP BY DATE(v.fecha), DATE_FORMAT(v.fecha, '%d/%m/%Y')
ORDER BY dia DESC;

-- 7 Ventas con el nombre del cliente y fecha de la venta
SELECT
  v.id_venta,
  COALESCE(v.numero_orden, CONCAT('#', v.id_venta)) AS numero_orden,
  v.fecha,
  DATE_FORMAT(v.fecha, '%d/%m/%Y') AS fecha_corta,
  COALESCE(c.nombre, v.cliente_ocasional) AS cliente,
  v.total
FROM ventas v
LEFT JOIN clientes c ON v.id_cliente = c.id_cliente
ORDER BY v.id_venta DESC;

-- 8 Ventas con el nombre del mesero/empleado que atendió
SELECT
  v.id_venta,
  COALESCE(v.numero_orden, CONCAT('#', v.id_venta)) AS numero_orden,
  DATE_FORMAT(v.fecha, '%d/%m/%Y') AS fecha_corta,
  e.nombre AS mesero,
  v.estado,
  v.metodo_pago,
  v.total
FROM ventas v
JOIN empleados e ON v.id_empleado = e.id_empleado
ORDER BY v.id_venta DESC;

-- 9 Detalle e importe de una comanda específica (Mesa/Venta 1)
SELECT dv.id_venta, p.nombre AS plato, dv.cantidad, dv.precio, (dv.cantidad * dv.precio) AS subtotal
FROM detalle_venta dv
JOIN productos p ON dv.id_productos = p.id_productos
WHERE dv.id_venta = 1;

-- 10 Total vendido e ingresos recaudados por plato
SELECT p.nombre AS plato, SUM(dv.cantidad) AS cantidad_total, SUM(dv.cantidad * dv.precio) AS ingresos_totales
FROM detalle_venta dv
JOIN productos p ON dv.id_productos = p.id_productos
GROUP BY p.id_productos, p.nombre;

-- 11 El plato más vendido (El plato estrella de Mamá Luz)
SELECT p.nombre AS plato_estrella, SUM(dv.cantidad) AS total_vendido
FROM detalle_venta dv
JOIN productos p ON dv.id_productos = p.id_productos
GROUP BY p.id_productos, p.nombre
ORDER BY total_vendido DESC
LIMIT 1;

-- 12 Cuánto dinero se le ha comprado en insumos a cada proveedor en total
SELECT pr.nombre AS proveedor, SUM(c.total) AS total_comprado
FROM compras c
JOIN proveedores pr ON c.id_proveedores = pr.id_proveedores
GROUP BY pr.id_proveedores, pr.nombre;

-- 13 Total de porciones / unidades en inventario
SELECT SUM(stock) AS total_unidades_inventario
FROM productos;

-- 14 Valor monetario invertido en el inventario actual según el precio de compra
SELECT SUM(stock * precio_compra) AS valor_monetario_inventario
FROM productos;

-- 15 Platos del menú que no han registrado ninguna venta
SELECT p.nombre AS plato_sin_ventas
FROM productos p
LEFT JOIN detalle_venta dv ON p.id_productos = dv.id_productos
WHERE dv.id_productos IS NULL;

-- 16 Listado de órdenes/ventas para el Dashboard ordenadas de la más reciente a la más antigua
SELECT
  v.id_venta,
  COALESCE(v.numero_orden, CONCAT('#', v.id_venta)) AS numero_orden,
  COALESCE(c.nombre, v.cliente_ocasional) AS cliente,
  GROUP_CONCAT(CONCAT(dv.cantidad, 'x ', p.nombre) SEPARATOR ' + ') AS plato_menu,
  COALESCE(e.nombre, 'Ana Bahos') AS atencion,
  v.metodo_pago,
  v.estado,
  v.total,
  v.fecha,
  DATE_FORMAT(v.fecha, '%d/%m/%Y') AS fecha_corta
FROM ventas v
LEFT JOIN clientes c ON v.id_cliente = c.id_cliente
LEFT JOIN empleados e ON v.id_empleado = e.id_empleado
LEFT JOIN detalle_venta dv ON v.id_venta = dv.id_venta
LEFT JOIN productos p ON dv.id_productos = p.id_productos
GROUP BY v.id_venta, v.numero_orden, c.nombre, v.cliente_ocasional, e.nombre, v.metodo_pago, v.estado, v.total, v.fecha
ORDER BY v.id_venta DESC;

-- 17 Consulta de extensión: Reservas activas de Cabañas y Agroturismo ("Proyección & Futuro")
SELECT
  r.codigo_reserva,
  r.nombre_visitante,
  s.modulo,
  s.nombre AS servicio,
  DATE_FORMAT(r.fecha_inicio, '%d/%m/%Y') AS fecha_ingreso,
  r.cantidad_personas,
  r.total,
  r.estado
FROM reservas_agroturismo r
JOIN servicios_agroturismo s ON r.id_servicio = s.id_servicio
ORDER BY r.fecha_inicio ASC;

-- 18 Verificación de integridad financiera (Ventas vs suma exacta de detalle_venta)
SELECT
  v.id_venta,
  v.numero_orden,
  v.total AS total_cabecera,
  GREATEST(COALESCE(SUM(dv.cantidad * dv.precio), 0) - v.descuento, 0) AS total_calculado_detalle
FROM ventas v
LEFT JOIN detalle_venta dv ON v.id_venta = dv.id_venta
GROUP BY v.id_venta, v.numero_orden, v.total, v.descuento;