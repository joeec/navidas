# Angelito Secreto

Aplicación web local con enfoque en **privacidad real** para organizar sorteos familiares de Angelito Secreto mediante un enlace único público y verificación individual con PIN.

## Características principales

### Página pública (`/`)
- Título **"Angelito Secreto"** y subtítulo **"¡La magia de regalar comienza con una sorpresa!"**.
- Formulario sencillo y optimizado para celular: PIN personal único + botón **"Descubrir mi Angelito"**.
- Sin listas de participantes ni resultados generales visibles.
- Animación festiva de caja de regalo abriéndose antes de revelar el nombre asignado.
- Resultados consistentes al volver a consultar (sin volver a sortear).

### Seguridad y privacidad (servidor local)
- Los emparejamientos nunca se envían al navegador en la ruta pública.
- El endpoint `POST /api/reveal` valida el PIN único en el servidor usando índice HMAC-SHA256 con secreto privado (`pinPepper`) y verificación `scrypt` (`crypto.timingSafeEqual`), devolviendo **únicamente** el nombre asignado a esa persona.
- Los PINs se almacenan únicamente como hashes `scrypt` con salt individual en `server/data/store.json`.
- Protección contra fuerza bruta: bloqueo temporal de 15 minutos tras 5 intentos fallidos por participante o IP.
- Registro de primera consulta, última consulta y cantidad de consultas por participante.

### Panel del administrador (`/admin`)
- Protegido con clave de administrador (configurada en el primer ingreso o mediante `ADMIN_PASSWORD` en `.env`) y cookie de sesión firmada (`HttpOnly`).
- Gestión de familiares (individual o lista en lote) y exclusiones opcionales ("no puede regalarle a...").
- Generación de sorteo aleatorio válido sin puntos fijos y respetando exclusiones.
- Generación de PINs individuales o en lote (4 o 6 dígitos) con exportación inmediata a **CSV**, **TXT** o mensaje listo para enviar por privado.
- Seguimiento en tiempo real de quién ya descubrió su asignación y quién sigue pendiente.
- Controles para pausar temporalmente la consulta pública, desbloquear intentos fallidos, cerrar definitivamente el sorteo o reiniciarlo.

## Cómo ejecutar localmente

```bash
npm install
npm run dev
```

- **Enlace público (participantes):** `http://localhost:5173/`
- **Panel administrador:** `http://localhost:5173/admin`

### Modo producción (un solo servidor)

```bash
npm run build
npm start
```

Esto inicia el servidor en `http://localhost:3001/` sirviendo tanto la API como la aplicación web compilada.

## Pruebas automatizadas

```bash
npm test
```
