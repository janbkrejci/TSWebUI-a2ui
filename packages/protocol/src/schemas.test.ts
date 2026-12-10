/// <reference types="node" />
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { BASIC_CATALOG_ID } from "./constants"
import { A2UI_SPEC_SOURCE, a2uiSchemaIds, a2uiSchemas } from "./schemas"

const vendorRoot = fileURLToPath(new URL("../schemas/a2ui/", import.meta.url))
const specRoot = join(vendorRoot, "v1_0")

const listFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })

/**
 * SHA-256 of every file under `v1_0/`, keyed by its path there. Upstream a2ui-project/a2ui at
 * commit 36725eee042da90c526f469f94246f96e16fdc35 (`specification/v1_0/` and `catalogs/basic/v1/`,
 * see ../schemas/a2ui/SOURCE.md).
 */
const UPSTREAM_SHA256: Record<string, string> = {
  "README.md": "4cb70dd5cb53e2e0c931a40faee249c3ef7c62d606cfb898e3762edb902494b6",
  "catalogs/basic/basic_catalog_implementation_guide.md":
    "2666a30839401e0f72ad34e675f781b79b6911db789c15e7124b6190933b2ddf",
  "catalogs/basic/catalog.json": "d4ce11f8fff2da8d5fd0b2793db524f6aa7eef541eefb6fe2b71f0efc17cbfa9",
  "catalogs/basic/examples/account-balance.json":
    "131e762849e175fb9dd2ff208c7f419ee551505af6a6a227d7a07ba459d29a6d",
  "catalogs/basic/examples/advanced-form-validator.json":
    "1fc97a81f4c781c62122cda0e99bbbafdebfce3fc789e181d8f72155651749d8",
  "catalogs/basic/examples/calendar-day.json":
    "0454a1809a152b9ce32215629a08957e39d4034de0811f038c10cbf73934681c",
  "catalogs/basic/examples/chat-message.json":
    "4b76bf7c15b6dcff6ad217d4541d03239e580906abf6ec4f862937efd4de11f5",
  "catalogs/basic/examples/child-list-template.json":
    "c97372694cbfacb241e9aefa6a5d28b82e40073634baee8df8a21ddad0e74e42",
  "catalogs/basic/examples/coffee-order.json":
    "09bed16387c709bd5cd7aaf0e7860abae63ca0918518223ffe050d74fc59d016",
  "catalogs/basic/examples/contact-card.json":
    "2c856fccb762f329bccf0fe30953c694f42f406ddc8ae966be23c33abf83b233",
  "catalogs/basic/examples/countdown-timer.json":
    "70d6f7c42b1246f96d8714b17ff1b861e7f138315685d9471c069e32fc95d078",
  "catalogs/basic/examples/credit-card.json":
    "7efd1e726167321060f0434de287733d1a703ef0fa9090c194603f5ae8c638c5",
  "catalogs/basic/examples/email-compose.json":
    "fa189d2cf271987f3e29a579bc81384772561a9f7cdf9addb47f26d68adbd90a",
  "catalogs/basic/examples/event-detail.json":
    "95362e9dc3a54d4eaaedd36a13bd158fda82b0c29a4a2d4033e8ef58026ae536",
  "catalogs/basic/examples/financial-data-grid.json":
    "dff32cee106d9ac93127f89c7e87e5ebdc899117ddfa4a396bb1423f62c04459",
  "catalogs/basic/examples/flight-status.json":
    "9a10681d3d4e8e4c37901132fb30d72c93eb43fcc16446df6ef8ebba55dd34f7",
  "catalogs/basic/examples/incremental-dashboard.json":
    "4f296ff6bab34479d5cbb1ddae6d4214bbee4eb8d5856349991a16cb38f0dde4",
  "catalogs/basic/examples/live-invitation-builder.json":
    "7b662fb0de1d80a576d894b74d4b8aedfbb02d7a76db77f07833070cbfcbcc6a",
  "catalogs/basic/examples/login-form.json":
    "99663889081957031c6f1814d7c52132a17451253b92488392cecbc41d5d5e1b",
  "catalogs/basic/examples/markdown-text.json":
    "e031e7be34b29841c687f27e216558460b193e3bcc9e1c9ca10664c42a77c6b8",
  "catalogs/basic/examples/modal.json":
    "a66c3381f8e03b2465b615042e849dc28a30e1ffb2af88cc021d6d69869572c9",
  "catalogs/basic/examples/movie-card.json":
    "03ba1d8e416286360d88fb0a16a8f7067d234585058669c2ca94999d251beec7",
  "catalogs/basic/examples/music-player.json":
    "deb3d10254dc0e5b98286c2553e182c944007776f95202fe5a76d036fa3f109e",
  "catalogs/basic/examples/notification-permission.json":
    "b8ec56d4b7454d0e940f2ce66a1e334c4b620ac325df019273cef138d8053e08",
  "catalogs/basic/examples/podcast-episode.json":
    "69c9122977186aff7258ba6b5ee88cb89c17bc24a75a941c66f1b83f779f833d",
  "catalogs/basic/examples/product-card.json":
    "fad2acee51b3d95d5ec51ab2c40504ddc38212674ac8f15407e765632611d7f4",
  "catalogs/basic/examples/purchase-complete.json":
    "6d62099f563b9cef391fb74667d5c9a2af5068214e6a844293cb2a418b0d0ec4",
  "catalogs/basic/examples/recipe-card.json":
    "d1c331d59aa751de88eef0386af3efdb3da62be4fd53dcfc880a39e0feada3ec",
  "catalogs/basic/examples/restaurant-card.json":
    "fb26e3c7154c19637143937f411c8050639e4e62fd7b57bc42020fd16c1f4826",
  "catalogs/basic/examples/scaffold-complex-layout.json":
    "e97c2e9d9c8901f71ddcffb28f7a266ab5a5cd03c9ca1c98776887adc58f563f",
  "catalogs/basic/examples/scaffold-formatted-text.json":
    "4d8a018697f9482d01d8bda56e20e78ff84fcbd4007808ccee39057cedd0ad93",
  "catalogs/basic/examples/scaffold-incremental.json":
    "79e839e4e47d38163acdb1a391d653cb9409eb65f5d22fdabc679cf8c92c14cd",
  "catalogs/basic/examples/scaffold-interactive-button.json":
    "7a35550233223e991abb6dcf99a798d8c1c26d601a495f18764067233f32b4d0",
  "catalogs/basic/examples/scaffold-row-layout.json":
    "9bcc86db9ac3583cf6205d23e240528f295f28cc28af6402ed109fde52508a93",
  "catalogs/basic/examples/scaffold-simple-login-form.json":
    "e0f8643566d4d4278db21f17208d079cca0f9e0b68096d958ea885c939ff94c1",
  "catalogs/basic/examples/scaffold-simple-text.json":
    "543cba95041aceb0baadd5d048efb83c1ae4ef88cb1a3843a99329eaf0b43736",
  "catalogs/basic/examples/shipping-status.json":
    "ed19e77a61621d522b7aaf9ffb170aca0d8255c525030d13a80a6fd9a8a0082b",
  "catalogs/basic/examples/software-purchase.json":
    "01d83efb03850118f9ca74d667ff5c9bf236e4df2b98bbdad432ed23cd85db4f",
  "catalogs/basic/examples/sports-player.json":
    "7043ed7c0b692179a36d9b87e3b3ae5e77f60f3449226f60ebb904ff5bc06473",
  "catalogs/basic/examples/stats-card.json":
    "2f3c5774670a1cf7fa143676a7f24aa6cda82f0d43d3946a266619d7cb70fbc0",
  "catalogs/basic/examples/step-counter.json":
    "3178362fc7952f9d0bf3fc9bf05c6702f29a69ace458c4cd0ff9ff2323e334f8",
  "catalogs/basic/examples/task-card.json":
    "19fe225b4cb34e57ce05c08a484602b68a469d6b454ddf6beb351690d66bc31f",
  "catalogs/basic/examples/track-list.json":
    "bc11c731cb47c64022bb04db991a31d06ff74ce72d62f5d4d552a241282cf3bb",
  "catalogs/basic/examples/user-profile.json":
    "01d20e5b22a07de9786208422355fe9abe639d0a47f9734b65fa8fb2f09ccbcd",
  "catalogs/basic/examples/weather-current.json":
    "210f22b4b5bd6a793c7dcb65b2e0d649ab24296685e3ff1a56e730ed7677a314",
  "catalogs/basic/examples/workout-summary.json":
    "908a2c2b5e21e9b2cfb79ee18d25d6e219e373c47d129271f6fa1e5b214ba86d",
  "docs/a2ui_custom_functions.md":
    "bf5f5dbbdc4f103cfc3e52fa37610ca4218276d70d1258b3d83c0b9bb4594347",
  "docs/a2ui_protocol.md": "50ce0de21a807456500aeda94532e85254954b0ab2f8ebafac92ef81266d6bd6",
  "docs/evolution_guide.md": "fb8ad5be1846578a234be189e37b5a22f5fdef0e284a83c3b6f858fec1e40fe2",
  "docs/sdks_spec.md": "0026e8bffe623e4af6e7dedc292f361a3b6ad866516e115512a53f38650b5898",
  "json/agent_capabilities.json":
    "6a4282dfb26af95a73d960572a31b91c5d5c89d1f9e54cbb8d24c599afcbc3a2",
  "json/agent_to_renderer.json": "2f575f783fdda0e4d175fe5d331661655e4a4901613262322792dae7e823761d",
  "json/agent_to_renderer_list.json":
    "3d3fef882fe5cc22932d3a91713defaeeb329126200954c06bf9f2c56df51c56",
  "json/agent_to_renderer_list_wrapper.json":
    "e306af2521e731db673415115d55b3d0e66453945c071e34298b4cb1dff88014",
  "json/catalog_definition.json":
    "836a48b2deb7ae76c3b68cb4e79c2faa24cba36d4d5396474894796797364d44",
  "json/common_types.json": "c4e78305be1de73eecb37f8179ba169730250611703683af291b18135a6430dc",
  "json/renderer_capabilities.json":
    "3ebd2889764d892df16d034643ecd9e3a3fc02f298fa05577b95d9e287e703de",
  "json/renderer_data_model.json":
    "16f7d6a9aa31fed6fd3a1deb924db14a759ff6514bfe386a0dca8c48389cdbc8",
  "json/renderer_to_agent.json": "58ecde02101f0f37566b5e238dc6ef6af628c3ff312fce0e17ab7670b7215465",
  "json/renderer_to_agent_list.json":
    "98899d7d16222207af3bfd9aab12aa7b8f68dc8b5267dcf76d867236235ec5d8",
  "json/renderer_to_agent_list_wrapper.json":
    "a0dbcaf2340def4485c287c19888aa81041ddee75e5717129457d4a39fbcc593",
  "json/sample.json": "7df58a955dfcd5241bfd5631df8fd291eb02d66f2f9a12304d5395517d64202f",
  "test/cases/agent_capabilities.json":
    "9154ec096b868e627a00df2ef9178a261a06b9ec1c1776a2120abba46c60de31",
  "test/cases/button_checks.json":
    "1fafaab78eaca43beab1c2b5193a6378dc0c5098b37b2f4b5145867e7ccc752d",
  "test/cases/call_agent_function_message.json":
    "dc752cda346a64cfd48bdeb850c954721132e94b39e61f4ddc303482ee463573",
  "test/cases/call_function_message.json":
    "9854d2b3c75638f228d398cd77ff1fd4a837889dedb2ce333818569bc36e9fba",
  "test/cases/catalog_schema_relaxation.json":
    "071692c76e2c21e8b11bdd4208b95a7896ec46359a5e7a7ec6c767a7eb2170be",
  "test/cases/checkable_components.json":
    "ac34b896ba215368a528d6ca37adaae19795dcbf872bb0b33e2df0348bd667d2",
  "test/cases/composition_constraints.json":
    "469ede847664c349d2801ae19e09a5f417b53f96c4a165804e8c4a8b5b7b05a4",
  "test/cases/contact_form_example.jsonl":
    "3aebbac244c539bfd2c2c80ef657e215a86bd6338f793996766c5b52b9165e04",
  "test/cases/contact_form_example_test.json":
    "212c4ba0d21b7747c91470749b70df5d21e21bbaec638d287c50b0c3d550da82",
  "test/cases/dynamic_value_validation.json":
    "7b6ebaae9257c66b624cc5c79312f88154bd3c8b2b1e8af512556fc6a58ad065",
  "test/cases/function_catalog_validation.json":
    "aa340b56e0aa97e941b52d7f06ed558d0eef8a60588899bee2db5b6f0d75b51b",
  "test/cases/function_definitions.json":
    "c19223bf12c88bbd46eeb53d3298f235611265146e74b4b4422ba86284e9f288",
  "test/cases/function_response.json":
    "d3784912a406e5626530583d5a1698b1ec265e33bc3d6965df5933710c99131d",
  "test/cases/icon_checks.json": "1c26b1f353212fec66e9482c0f9a17db9051edf19f63237bc29fc829dbe3d58f",
  "test/cases/initial_state_validation.json":
    "5f5daeaf0dafeafc1d6f1fb54905256d5b85f9a8205488461f7b9a5383323e1e",
  "test/cases/renderer_messages.json":
    "a5947e13e6b9fd99a33d5c8e4dd1410aa11bc2b0df4e29d9df22a074a54365ac",
  "test/cases/tabs_checks.json": "390e42fab63f9c2918f094177b32d88c2d50661d71737abe77a03969618f451b",
  "test/cases/text_variants.json":
    "c104f9ffd0ea02225d247ee50fd77f2b9b00eeb9c297e69a82d297237f39bf80",
  "test/testing_catalog.json": "12a5f4dc96b7973596035f92ab5af2d6cd6be1045d32a71a72e55426a4d54807",
}

const files = listFiles(specRoot)
  .map((path) => relative(specRoot, path).split("\\").join("/"))
  .sort()

describe("vendored A2UI v1.0 artifacts", () => {
  it("are byte-identical to upstream", () => {
    expect(files).toEqual(Object.keys(UPSTREAM_SHA256).sort())
    for (const file of files) {
      const hash = createHash("sha256")
        .update(readFileSync(join(specRoot, file)))
        .digest("hex")
      expect(hash, file).toBe(UPSTREAM_SHA256[file])
    }
  })

  it.each(files.filter((path) => path.endsWith(".json")))("parses %s", (path) => {
    expect(() => JSON.parse(readFileSync(join(specRoot, path), "utf8"))).not.toThrow()
  })

  it("parses every line of the JSONL test case", () => {
    const lines = readFileSync(join(specRoot, "test/cases/contact_form_example.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow()
  })

  it("declares the v1_0 basic catalog $id and catalogId", () => {
    const catalog: unknown = JSON.parse(
      readFileSync(join(specRoot, "catalogs/basic/catalog.json"), "utf8")
    )
    expect(catalog).toMatchObject({ $id: BASIC_CATALOG_ID, catalogId: BASIC_CATALOG_ID })
  })
})

describe("the vendored tree", () => {
  it("ships LICENSE and SOURCE.md with the pinned commit, and no other version", () => {
    expect(readdirSync(vendorRoot).sort()).toEqual(["LICENSE", "SOURCE.md", "v1_0"])
    expect(readFileSync(join(vendorRoot, "SOURCE.md"), "utf8")).toContain(A2UI_SPEC_SOURCE.commit)
  })
})

describe("schemas module", () => {
  const names = Object.keys(a2uiSchemas) as Array<keyof typeof a2uiSchemas>

  it("exposes all 13 documents", () => {
    expect(names).toHaveLength(13)
    expect(Object.keys(a2uiSchemaIds).sort()).toEqual([...names].sort())
  })

  it.each(names)("exposes %s with its declared $id", (name) => {
    expect(a2uiSchemas[name].$id).toBe(a2uiSchemaIds[name])
    expect(a2uiSchemaIds[name].startsWith("https://a2ui.org/specification/v1_0/")).toBe(true)
  })
})
