12 EDITABLE BUSINESS CARD CANVASES

Open index.html after extracting the ZIP. Choose a card, select or drag layers, edit the properties, and click Download edited JSON to save changes. No Canva or Figma account is needed.

Each of the 12 JSON documents follows the supplied b (1).json structure: canvas, brand_theme, and layers. The sample specifies 1080 x 1920 px; these exports adapt the HTML card compositions to that size rather than capturing screenshots. Text remains text, containers remain shapes, and buttons include editable labels and interaction metadata. Portraits, QR codes, and icons are independently replaceable image layers.

ASSETS AND LINKS
Keep the assets directory beside the JSON files. All image references are relative; no image CDN is required. Contact actions point to included VCF files. Campus links to the sample resume PDF; Maya and Daymark link to their included sample pages. Social profile URLs and .example contact addresses remain fictional placeholders. Dialog/form actions are represented as email links; website JavaScript is not embedded in the canvas format.

SCHEMA NOTES FOR ENGINEERING
Coordinates (including any children) are absolute canvas pixels, as in the supplied example. z_index controls stacking. Container layers are backgrounds behind separate text/image objects. Styling uses the supplied keys. Additional fields used are layout.rotation_deg (clockwise degrees), styling.object_fit (cover/contain), styling.font_style, and font_family on buttons. line_height is a multiplier. Image border_radius clips the image. Icons/brand marks are SVG image assets; photos/QRs are PNG assets. The included editor implements these fields and runs locally without installation.

Fonts: Geist and Geist Mono are design font names, with Arial and Courier fallbacks; Newsreader has a Georgia fallback. Install the named fonts in your target editor if exact font metrics are required. The local preview uses installed fonts and fallbacks. QR assets retain their original contact payloads.

VALIDATION AND LIMITS
All JSON files, layer IDs, bounds, asset paths, contact files, and QR payloads were checked. A static contact sheet was reviewed for text fit. The engineering editor and formal JSON schema were not provided, so import compatibility with their application is unverified. This is a custom schema conversion, not Fabric.js or Konva serialization. The included preview/editor is supplementary and has not been browser-tested.
