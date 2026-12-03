# Proyecto_MamaLuz_MD

# 🍲 Comida Típica de Mamá Luz

Plataforma web full-stack para la gestión integral de restaurante de comida tradicional de páramo y proyección agroempresarial (**Hospedaje en Cabañas, Recorridos Campesinos y Vivencia Ganadera**), con sedes en la **Vereda Chuscales (Totoró, Cauca)** y **Popayán, Cauca**.

Desarrollado con el apoyo del **SENA – Centro de Gestión Agroempresarial del Oriente**.

---

## ✨ Características Principales

### 🍽️ Módulo de Restaurante y Pedidos
* **Catálogo interactivo por categorías:** Combos & Menús, Fogón Tradicional, Bebidas Calientes, Amasijos, Adicionales, Postres & Dulces y Bebidas Frías.
* **Buscador y filtros dinámicos:** Búsqueda en tiempo real por plato o bebida y guardado de búsquedas frecuentes por cliente.
* **Carrito de compras sincronizado:** Personalización de platos, validación de stock en tiempo real, aplicación de cupones promocionales (`PARAMO15`, `FOGONGRATIS`) y selección de modalidad (**Domicilio**, **Para llevar** o **En mesa**).
* **Experiencia de usuario adaptativa:** Modo claro cálido y modo oscuro de alto contraste, perfil personalizable, lista de favoritos y centro de notificaciones.

### 🌱 Extensión: Proyección & Futuro (Agroturismo y Pecuaria)
* **Cabañas de Páramo (Hospedaje):** Reserva de cabañas individuales, para pareja y familiares en Chuscales.
* **Recorridos Rurales y Cosecha Campesina:** Senderismo por cultivos nativos de papa, fresa y mortiño.
* **Vivencia Ganadera y Labores de Granja:** Experiencias pecuarias, ordeño tradicional y elaboración artesanal de cuajada.

### 📊 Panel Administrativo y Seguridad
* **Control de acceso basado en roles:** Separación entre `cliente` y `administrador` con contraseñas cifradas (`bcrypt`).
* **Dashboard gerencial:** Indicadores clave (KPIs) de ventas diarias, platos más vendidos, inventario valorizado, alertas de bajo stock (`< 10` unidades) y productos próximos a vencer.
* **Trazabilidad y auditoría:** Registro automático de operaciones en `auditoria_eventos`.

---

## 🛠️ Stack Tecnológico

* **Backend:** Node.js, Express.js
* **Motor de Plantillas:** EJS (estructura modular con parciales reutilizables)
* **Frontend:** HTML5, CSS3 personalizado, Bootstrap 5.3, JavaScript (ES6+)
* **Base de Datos:** MySQL 8.0+ (Triggers transaccionales, Procedimientos Almacenados, Restricciones `CHECK` e Índices de rendimiento)

---

## 📁 Estructura del Proyecto

```text
Proyecto_MamaLuz/
├── database/
│   └── comidatipica_mamaluz.sql   # Script completo de BD (tablas, triggers, SP, datos y consultas)
├── src/
│   ├── public/                    # Hojas de estilo, imágenes (/img, /img2, /img3) y scripts cliente
│   ├── routes/                    # Rutas y controladores de Express
│   ├── views/                     # Vistas EJS y parciales (head, navigation, footer)
│   ├── database.js                # Configuración del pool de conexión a MySQL
│   └── index.js                   # Punto de entrada del servidor Express
├── .gitignore
├── package.json
└── README.md


git clone https://github.com/liluna21/Proyecto_MamaLuz_MD.git