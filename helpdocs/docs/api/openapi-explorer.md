---
sidebar_position: 2
title: Interactive API explorer
---

# Interactive API explorer

Browse every endpoint with **request body**, **response JSON**, and **schema** definitions in Swagger UI.

import SwaggerEmbed from '@site/src/components/SwaggerEmbed';

<SwaggerEmbed />

## OpenAPI schema

Download the machine-readable spec:

```
https://eventsapi.pana.space/api/schema/
```

YAML format:

```
https://eventsapi.pana.space/api/schema/?format=yaml
```

Refresh the local copy in this repo:

```bash
cd helpdocs
npm run fetch-schema
```

The file is saved to `static/openapi-schema.yaml`.

## Guides vs explorer

| Resource | Use |
| -------- | --- |
| [API overview](./intro.md) | Base URL, auth, conventions |
| Section guides (Events, Leads, …) | Common flows with copy-paste JSON examples |
| **This page** | Full endpoint list with live schemas |
