import { existsSync, readFileSync } from "node:fs";
import { it, expect } from "vitest";
it("ships no static game catalogue or default model",()=>{
 for(const name of ["public/preview.json","public/components.json","public/models/gladius.glb","src-tauri/seed/ships-1.json"])expect(existsSync(new URL("../"+name,import.meta.url))).toBe(false);
 const source=readFileSync(new URL("../src-tauri/src/data.rs",import.meta.url),"utf8");expect(source).not.toContain('include_str!("../seed/');
});
