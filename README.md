# IAF_ENTREGA

Billetera web de pruebas para revisar transferencias en español antes de autorizarlas. En **Simulación**, las operaciones usan un saldo ficticio en SQLite. En **Red local**, la transferencia mueve tokens IAF de prueba mediante una cuenta inteligente ERC-7579, un EntryPoint ERC-4337 v0.7, Alto y un paymaster local.

## Requisitos

- Node.js 24 y npm.
- Internet para instalar dependencias y usar el asistente de IA. El formulario manual funciona sin clave de API.
- Para firmar, una billetera Ethereum como MetaMask instalada en tu navegador de escritorio. Para ejecutar Anvil y Alto en Windows, usá Docker Desktop en modo de contenedores Linux con Docker Compose. En Codespaces, Docker corre dentro del entorno remoto.

## Ejecutar en GitHub Codespaces

### Configurar el secreto de IA

1. Desde tu cuenta de GitHub, abrí **Settings → Codespaces** y elegí **New secret**. [Configuración de Codespaces](https://github.com/settings/codespaces)
2. En **Name**, usá la variable de `.env.example` que corresponda a tu clave, por ejemplo `OPENAI_API_KEY`. Pegá la clave en **Value**, elegí `MagicPanch/IAF_ENTREGA` en **Repository access** y guardá el secreto. [Secretos de Codespaces](https://docs.github.com/en/codespaces/managing-your-codespaces/managing-your-account-specific-secrets-for-github-codespaces)
3. Si el Codespace estaba abierto, detenelo desde GitHub y volvé a abrirlo para que cargue el secreto. Con la clave cargada como variable de entorno, el aviso `.env not found. Continuing without it.` es normal. Dejá las claves vacías en `.env.example`.

Si usás OpenAI y recibís un `429`, revisá la cuota y los límites de tu proyecto de API. ChatGPT Plus y la API se facturan por separado. Mientras tanto podés preparar la misma transferencia con el formulario. [Facturación de ChatGPT y la API](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)

### Levantar la aplicación

Creá un Codespace desde **Code → Codespaces → Create codespace** o retomá el que ya tenés. Si retomás uno, actualizá el código con `git pull --ff-only`. En la terminal del Codespace, ejecutá el siguiente comando.

```bash
bash .devcontainer/start.sh
```

El contenedor prepara las dependencias y el script levanta Anvil, despliega los contratos, inicia Alto y sirve la billetera. Si frenás la aplicación con `Ctrl+C`, podés ejecutar `bash .devcontainer/start.sh` de nuevo.

En **Ports**, abrí **Billetera IAF** (puerto `3000`) en tu navegador de escritorio y mantené el puerto privado. Si ves una pantalla en blanco o un `403` en `app.js`, volvé a abrir el enlace desde **Ports** en el perfil donde iniciaste sesión en GitHub y recargá con `Ctrl+Shift+R`. [Puertos de Codespaces](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)

### Conectar Anvil a tu PC con VS Code de escritorio

1. Instalá la extensión **GitHub Codespaces** en el VS Code de tu PC e iniciá sesión con la misma cuenta de GitHub. En la lista de tus Codespaces, elegí **Open in Visual Studio Code** para abrir el Codespace donde corre la app. [Abrir Codespaces en VS Code](https://docs.github.com/en/codespaces/developing-in-a-codespace/using-github-codespaces-in-visual-studio-code)
2. En esa ventana de VS Code, abrí **Ports → Forward a Port**, ingresá `8545` y verificá que la dirección local sea `127.0.0.1:8545`. Dejá la ventana conectada durante la prueba. MetaMask usa esa dirección para llegar a Anvil. Mantené `8545` privado y `4337` dentro del Codespace. [Reenviar un puerto con VS Code](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace?tool=vscode)

Si ya tenés GitHub CLI instalado y autenticado en tu PC, también podés abrir el túnel desde **PowerShell local**. Obtené el nombre completo con `echo "$CODESPACE_NAME"` en la terminal del Codespace. Si PowerShell muestra que `gh` no está disponible, usá el reenvío desde VS Code. [GitHub CLI](https://cli.github.com/manual/gh_codespace_ports_forward)

```powershell
gh codespace ports forward 8545:8545 --codespace NOMBRE_DEL_CODESPACE
```

Para verificar la red y el patrocinio desde la terminal del Codespace podés correr la prueba sin MetaMask ni clave de API.

```bash
bash .devcontainer/start.sh --test
```

Si Alto no arranca, revisá `docker compose logs alto`. Al terminar, detené el Codespace desde GitHub.

## Ejecutar en Windows

```powershell
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run dev
```

Abrí **http://127.0.0.1:3000**. Para habilitar la IA, completá en `.env` la variable de tu clave según `.env.example` y reiniciá el servidor. El backend envía el texto al servicio de IA. Las claves quedan en el servidor y `.env` está excluido de Git.

Para editar la interfaz con recarga automática, dejá el backend corriendo en el puerto 3000 y ejecutá `npm.cmd run dev:vite` en otra terminal. Vite se descarga la primera vez y sirve la interfaz en `http://127.0.0.1:5173`.

En **Simulación**, probá «Transferí 1500 pesos a Sofía». Revisá la propuesta y confirmá. El saldo inicial pasa de ARS 50.000 a ARS 48.500 y aparece un movimiento. La base queda en `.wallet/wallet.sqlite`.

## Ejecutar la red local

Con Docker Desktop iniciado, ejecutá desde la raíz:

```powershell
npm.cmd --prefix chain install
docker compose up -d anvil
node chain/bootstrap.ts
docker compose up -d alto
npm.cmd run dev
```

El arranque despliega los contratos, financia el paymaster y genera la configuración de Alto bajo `.wallet/`. Anvil usa `http://127.0.0.1:8545`, cadena 31337. Alto escucha en `http://127.0.0.1:4337`.

Para reiniciar Anvil desde cero, ejecutá `docker compose down` y repetí los pasos de red local. El arranque vuelve a desplegar si la cadena está vacía. La base del modo Simulación se conserva. Reiniciar el servidor web descarta los borradores y el historial de sesión de Red local. Las operaciones confirmadas siguen consultables en Anvil hasta reiniciar esa cadena.

## Probar una transferencia con MetaMask

1. Abrí la app en el mismo perfil del navegador donde habilitaste MetaMask. Si la extensión te muestra la pantalla de bienvenida, creá una billetera nueva para la demo. Si ya tenés una, podés crear una cuenta Ethereum de prueba dentro de ella. [Crear una billetera en MetaMask](https://support.metamask.com/es/start/creating-a-new-wallet)
2. Entrá a **Red local → Conectar billetera**, autorizá la cuenta de prueba y aceptá el cambio a Anvil. Si agregás la red manualmente, usá la RPC `http://127.0.0.1:8545`, el ID de cadena `31337` y la moneda `ETH`. La primera conexión crea una cuenta inteligente para esa dirección y le asigna 100 IAF de prueba. El paymaster cubre el gas.
3. Pedí «Transferí 10 IAF a Sofía» y elegí **Preparar con IA**, o completá el formulario y elegí **Revisar transferencia**. Verificá destinatario e importe, hacé clic en **Firmar y enviar** y confirmá la solicitud en MetaMask.
4. Esperá **Confirmada en Anvil**. En **Movimientos** aparecen los hashes de la `UserOperation` y de la transacción, el gas pagado por el paymaster y el tiempo de confirmación observado. Si era la primera transferencia de esa cuenta, el saldo queda en 90 IAF.

### Resolver problemas al firmar

- **La app pide instalar una billetera.** Abrí la URL del puerto `3000` en una pestaña del navegador donde MetaMask esté habilitado. Usá esa pestaña para firmar.
- **MetaMask indica que la cuenta no está autorizada.** Abrí la extensión desde su ícono y revisá si hay una solicitud pendiente. Si persiste el error, desconectá el sitio desde los permisos de MetaMask, recargá la app y volvé a conectar la cuenta de prueba.
- **Alto rechaza la comisión de gas.** Si la app avisa que cambió el precio del gas, revisá el borrador actualizado, elegí **Firmar y enviar** y aprobá la nueva firma.

### Evidencia de la demo

Transferencia de 10 IAF a Sofía confirmada en Anvil con gas patrocinado. La pantalla muestra una confirmación observada de 2265 ms para esa operación.

![Transferencia de 10 IAF a Sofía confirmada en Anvil con los hashes y el gas patrocinado](docs/images/operacion-confirmada-anvil.png)

## Pruebas

```powershell
npm.cmd test
npm.cmd run test:chain
```

Las pruebas principales verifican importes, saldo, idempotencia, flujo HTTP, la integración de IA con respuestas simuladas y el transporte MCP. La prueba de cadena requiere Anvil y Alto y comprueba la firma, el recibo, el depósito del paymaster y el saldo del destinatario. Utiliza claves y tokens de desarrollo y no consume una API de IA. Para la prueba real de IA, usá el recorrido de la interfaz con tu clave configurada.

## Arquitectura y alcance

- La interfaz React utiliza un servidor Node.js. El backend obtiene un borrador estructurado del servicio de IA y valida los datos antes de la revisión.
- En red local, el backend usa MCP por `stdio` para resolver contactos, consultar saldo y preparar la operación. Una billetera externa firma la operación y el backend la remite a Alto.
- La cuenta reutiliza la implementación modular de OpenZeppelin con un módulo validador ECDSA y un módulo ejecutor para el token de prueba. Los contratos están destinados a la demostración en Anvil.
- La prueba de entrega usa la cadena local. Sepolia, la app móvil nativa, EIP-7702, la recuperación social, la auditoría y el encuadre regulatorio del producto operativo quedan para entregas posteriores.
