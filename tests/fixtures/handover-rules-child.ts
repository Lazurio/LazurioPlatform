import { mock } from "bun:test";
import Ajv2020 from "ajv/dist/2020";
import handover from "./machine-context.json";

// Run by tests/handover-rules.test.ts in its own process, whose modules are
// loaded once, with an Ajv that counts its compilations and fails on demand.
let compiled = 0;
let broken = false;
class CountedAjv extends Ajv2020 {
  constructor(options?: ConstructorParameters<typeof Ajv2020>[0]) {
    super(options);
    this.compile = new Proxy(this.compile, {
      apply: (target, _, args) => {
        compiled++;
        if (broken) throw new Error("Not compiled");
        return Reflect.apply(target, this, args);
      },
    });
  }
}
mock.module("ajv/dist/2020", () => ({ default: CountedAjv }));
const { parseMachineHandover } = await import("../../src/machine/context");
const read = (value: unknown) => {
  try {
    parseMachineHandover(Buffer.from(JSON.stringify(value)));
    return "accepted";
  } catch (error) {
    return (error as Error).message;
  }
};
const onLoad = compiled;
broken = true;
const whileBroken = read(handover);
broken = false;
compiled = 0;
const valid = read(handover);
const again = read(handover);
console.log(JSON.stringify({ onLoad, whileBroken, valid, again, compiled }));
