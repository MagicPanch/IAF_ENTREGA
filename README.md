# IAF_ENTREGA

Billetera web de pruebas para revisar transferencias en español antes de autorizarlas. En **Simulación**, las operaciones usan un saldo ficticio en SQLite. En **Red local**, la transferencia mueve tokens IAF de prueba mediante una cuenta inteligente ERC-7579, un EntryPoint ERC-4337 v0.7, Alto y un paymaster local.

## Requisitos

- Node.js 24 y npm.
- Internet para instalar dependencias y utilizar la API de Gemini u OpenAI. Para el asistente, configurá la clave de tu proyecto en el backend.
- Para Red local, Docker Desktop en modo de contenedores Linux, Docker Compose y una billetera Ethereum en el navegador, por ejemplo MetaMask.

## Ejecutar en GitHub Codespaces

1. Subí el proyecto a GitHub. En el repositorio, abrí **Code → Codespaces → Create codespace**. El contenedor instala Node.js 24, Docker Compose y las dependencias del proyecto.
2. Creá una clave en [Google AI Studio](https://aistudio.google.com/api-keys) y guardala como `GEMINI_API_KEY` en [Settings → Codespaces → Secrets](https://github.com/settings/codespaces). Autorizá este repositorio. Al cargar ese secreto, la app usa Gemini 3.5 Flash-Lite. Si preferís OpenAI, configurá únicamente `OPENAI_API_KEY`. Si el Codespace ya estaba abierto, detenelo y volvé a iniciarlo para cargar el secreto. [Secretos de Codespaces](https://docs.github.com/en/codespaces/managing-your-codespaces/managing-your-account-specific-secrets-for-github-codespaces)
3. En la terminal del Codespace, ejecutá:

   ```bash
   bash .devcontainer/start.sh
   ```

   El comando levanta Anvil, despliega los contratos, arranca Alto y sirve la billetera. Abrí **Billetera IAF** desde **Ports → 3000** y mantené el puerto privado. [Puertos reenviados de Codespaces](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)

Para **firmar desde la billetera del navegador**, abrí un túnel privado desde tu computadora. Usá **Forward a Port** para el 8545 en VS Code de escritorio conectado al Codespace, o ejecutá este comando en tu terminal local con GitHub CLI:

```bash
gh codespace ports forward 8545:8545 --codespace NOMBRE_DEL_CODESPACE
```

Con el túnel abierto, la billetera llega a la RPC en `http://127.0.0.1:8545`, red 31337. Alto queda dentro del Codespace. Mantené los puertos de RPC fuera de la exposición pública. [GitHub CLI](https://cli.github.com/manual/gh_codespace_ports_forward)

Para verificar la red y el patrocinio sin una extensión de navegador ni consultas a la API de IA, ejecutá en el Codespace:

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

Abrí **http://127.0.0.1:3000**. Para habilitar la IA, editá `.env`, completá `GEMINI_API_KEY` u `OPENAI_API_KEY` y reiniciá el servidor. Si hay dos claves, Gemini tiene prioridad. Podés cambiar los modelos con `GEMINI_MODEL` u `OPENAI_MODEL`. El backend envía el texto al proveedor seleccionado. Las claves quedan en el servidor y `.env` está excluido de Git. El formulario manual se puede usar desde el primer arranque.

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

El arranque despliega los contratos, financia el paymaster y genera la configuración de Alto bajo `.wallet/`. Anvil usa `http://127.0.0.1:8545`, cadena 31337. Alto escucha en `http://127.0.0.1:4337`. Usá una dirección nueva de prueba en tu billetera. La primera conexión crea una cuenta inteligente controlada por esa dirección y le asigna 100 IAF.

1. Entrá a **Red local** y elegí **Conectar billetera**. Aceptá el cambio a Anvil.
2. Pedí «Transferí 10 IAF a Sofía» o usá el formulario.
3. Revisá el destinatario, el importe y el patrocinio. Elegí **Firmar y enviar** y aprobá la firma.
4. Esperá el recibo. El panel muestra los hashes, el gas pagado por el paymaster y el saldo de 90 IAF leído de la cadena.

Para reiniciar Anvil desde cero, ejecutá `docker compose down` y repetí los pasos de red local. El arranque vuelve a desplegar si la cadena está vacía. La base del modo Simulación se conserva. Reiniciar el servidor web descarta los borradores y el historial de sesión de Red local. Las operaciones confirmadas siguen consultables en Anvil hasta reiniciar esa cadena.

## Pruebas

```powershell
npm.cmd test
npm.cmd run test:chain
```

Las pruebas principales verifican importes, saldo, idempotencia, flujo HTTP, las integraciones de Gemini y OpenAI con respuestas simuladas y el transporte MCP. La prueba de cadena requiere Anvil y Alto y comprueba la firma, el recibo, el depósito del paymaster y el saldo del destinatario. Utiliza claves y tokens de desarrollo y no consume una API de IA. Para la prueba real de IA, usá el recorrido de la interfaz con tu clave configurada.

## Arquitectura y alcance

- La interfaz React utiliza un servidor Node.js local. El backend obtiene el borrador estructurado de Gemini u OpenAI y valida los datos antes de la revisión.
- En red local, el backend usa MCP por `stdio` para resolver contactos, consultar saldo y preparar la operación. Una billetera externa firma la operación y el backend la remite a Alto.
- La cuenta reutiliza la implementación modular de OpenZeppelin con un módulo validador ECDSA y un módulo ejecutor para el token de prueba. Los contratos están destinados a la demostración en Anvil.
- La prueba de entrega usa la cadena local. Sepolia, la app móvil nativa, EIP-7702, la recuperación social, la auditoría y el encuadre regulatorio del producto operativo quedan para entregas posteriores.
