import { ENGINE_SOURCE_HASH, ENGINE_WASM_BASE64 } from "#blood/engine_wasm";

interface EngineInstance {
  allocate: (bytes: number) => number;
  memory: WebAssembly.Memory;
  release: (pointer: number, bytes: number) => void;
  respond: (
    name: string,
    request: number,
    requestBytes: number,
    reply: number,
    capacity: number,
  ) => number;
}

const FIRST_REPLY_BYTES = 32 * 1024;
const ALIGNMENT = 16;

let compiled: WebAssembly.Module | undefined;
let idle: EngineInstance | undefined;

function instantiate(): EngineInstance {
  compiled ??= new WebAssembly.Module(
    Uint8Array.from(atob(ENGINE_WASM_BASE64), (character) => character.charCodeAt(0)),
  );
  const { exports } = new WebAssembly.Instance(compiled);
  const { memory } = exports;
  if (!(memory instanceof WebAssembly.Memory)) {
    throw new TypeError("The rules engine does not export its memory");
  }
  const call = (name: string, ...args: number[]): number => {
    const exported = exports[name];
    if (typeof exported !== "function") {
      throw new TypeError(`The rules engine (${ENGINE_SOURCE_HASH}) does not export ${name}`);
    }
    return Number(Reflect.apply(exported, undefined, args));
  };
  call("__wasm_call_ctors");
  return {
    allocate: (bytes) => {
      const pointer = call("blood_alloc", bytes, ALIGNMENT) >>> 0;
      if (pointer === 0) {
        throw new Error(`The rules engine could not allocate ${bytes} bytes`);
      }
      return pointer;
    },
    memory,
    release: (pointer, bytes) => {
      call("blood_free", pointer, bytes);
    },
    respond: call,
  };
}

function exchange(engine: EngineInstance, name: string, request: Uint8Array): Uint8Array {
  const input = engine.allocate(request.length);
  new Uint8Array(engine.memory.buffer).set(request, input);
  let capacity = FIRST_REPLY_BYTES;
  for (;;) {
    const output = engine.allocate(capacity);
    const length = engine.respond(name, input, request.length, output, capacity);
    if (length <= capacity) {
      const reply = new Uint8Array(engine.memory.buffer).slice(output, output + length);
      engine.release(output, capacity);
      engine.release(input, request.length);
      return reply;
    }
    engine.release(output, capacity);
    capacity = length;
  }
}

/** Sends one JSON request. An instance that traps is dropped, so the next call starts clean. */
export function askEngine(request: unknown, name = "chronotunes_engine"): unknown {
  const engine = idle ?? instantiate();
  idle = undefined;
  const bytes = exchange(engine, name, new TextEncoder().encode(JSON.stringify(request)));
  const reply: unknown = JSON.parse(new TextDecoder().decode(bytes));
  idle = engine;
  return reply;
}

export function decide(task: unknown): unknown {
  return askEngine(task, "chronotunes_app");
}
