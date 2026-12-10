# TSWebUI app (client only)

The agent (`src/agent.ts`) runs in the browser through `inProcessConnection`. No server is needed.

```sh
npm install
npm run dev
```

`src/agent.ts` builds the UI from the blueprints `shellApp` and `crudResource`. The records live in
memory (`memorySource`). Use `restSource({ url })` to read and write a REST API instead.
