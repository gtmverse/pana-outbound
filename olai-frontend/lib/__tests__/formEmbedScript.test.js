import {
  buildFormEmbedCode,
  FORM_EMBED_IFRAME_ATTR,
  getFormEmbedScriptUrl,
} from "../formEmbedScript";

describe("formEmbedScript", () => {
  const prevEnv = process.env;

  beforeEach(() => {
    process.env = { ...prevEnv };
    delete process.env.NEXT_PUBLIC_FORM_EMBED_SCRIPT_URL;
    delete process.env.NEXT_PUBLIC_PUBLIC_BASE_DOMAIN;
    delete process.env.NEXT_PUBLIC_APP_DOMAIN;
  });

  afterAll(() => {
    process.env = prevEnv;
  });

  it("builds embed snippet with hosted script and iframe marker", () => {
    const scriptUrl = "https://mathiverse.gridapps.in/embed.js";
    const code = buildFormEmbedCode(
      "https://mathiverse.gridapps.in/f/form-id?embed=1",
      scriptUrl,
    );

    expect(code).toContain(`<script src="${scriptUrl}" async></script>`);
    expect(code).toContain(`${FORM_EMBED_IFRAME_ATTR}="embed"`);
    expect(code).toContain("include the script once per page");
  });

  it("uses NEXT_PUBLIC_FORM_EMBED_SCRIPT_URL when set", () => {
    process.env.NEXT_PUBLIC_FORM_EMBED_SCRIPT_URL =
      "https://cdn.example.com/embed.js";

    expect(getFormEmbedScriptUrl()).toBe("https://cdn.example.com/embed.js");
  });
});
