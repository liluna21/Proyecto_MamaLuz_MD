import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const dbName = String(process.env.DB_NAME || 'comidatipica_mamaluz').trim();
const parsedPort = Number(process.env.DB_PORT);
const dbPort = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3306;
const parsedLimit = Number(process.env.DB_CONNECTION_LIMIT);
const connectionLimit = Number.isInteger(parsedLimit) && parsedLimit > 0 && parsedLimit <= 100 ? parsedLimit : 10;

// Confidencialidad: Validación silenciosa de variables sensibles (nunca se imprimen contraseñas ni tokens en consola)
if (!process.env.DB_PASSWORD) {
    console.warn('⚠️ Advertencia de configuración: DB_PASSWORD no definida en .env (usando contraseña vacía local).');
}

export const pool = mysql.createPool({
    host: String(process.env.DB_HOST || 'localhost').trim(),
    user: String(process.env.DB_USER || 'root').trim(),          // Usuario en MySQL (desde .env)
    password: String(process.env.DB_PASSWORD ?? ''),              // Contraseña de MySQL (desde .env)
    database: dbName,
    port: dbPort,
    waitForConnections: true,
    connectionLimit,
    queueLimit: 0,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    charset: 'utf8mb4',
    decimalNumbers: true,
    namedPlaceholders: false,
    multipleStatements: false
});

// Helper para ejecutar consultas parametrizadas con manejo controlado de errores
export async function ejecutarConsulta(sql, params = []) {
    try {
        const parametrosSeguros = Array.isArray(params) ? params : [params];
        const [rows] = await pool.execute(sql, parametrosSeguros);
        return rows;
    } catch (err) {
        console.error('❌ Error en consulta MySQL:', err.code || 'DB_QUERY_ERROR', '-', err.message);
        throw err;
    }
}

// Helper transaccional atómico (Integridad: COMMIT automático o ROLLBACK garantizado ante fallos)
export async function ejecutarTransaccion(callbackTransaccion) {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        const resultado = await callbackTransaccion(connection);
        await connection.commit();
        return resultado;
    } catch (err) {
        await connection.rollback().catch(() => {});
        console.error('❌ Transacción MySQL revertida (ROLLBACK):', err.code || 'DB_TX_ERROR', '-', err.message);
        throw err;
    } finally {
        connection.release();
    }
}

// Verificación de estado de salud de MySQL para monitoreo de disponibilidad
export async function verificarSaludBD() {
    let connection;
    try {
        connection = await pool.getConnection();
        await connection.ping();
        return { ok: true, database: dbName };
    } catch (err) {
        return { ok: false, code: err.code || 'DB_PING_ERROR' };
    } finally {
        if (connection) connection.release();
    }
}

// Verificación opcional de conexión al arrancar el servidor (sin exponer credenciales)
pool.getConnection()
    .then(connection => {
        console.log(`✅ Conexión exitosa a la BD MySQL: ${dbName}`);
        connection.release();
    })
    .catch(err => {
        console.error('❌ Error conectando a MySQL:', err.code || 'DB_CONN_ERROR', '-', err.message);
    });