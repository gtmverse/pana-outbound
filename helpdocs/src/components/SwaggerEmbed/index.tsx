import React from 'react';

const SWAGGER_URL = 'https://eventsapi.pana.space/api/docs/';

export default function SwaggerEmbed(): React.ReactElement {
  return (
    <div style={{width: '100%', height: '80vh', minHeight: 640, border: '1px solid var(--ifm-toc-border-color)', borderRadius: 8, overflow: 'hidden'}}>
      <iframe
        title="Pana API — Swagger UI"
        src={SWAGGER_URL}
        style={{width: '100%', height: '100%', border: 0}}
      />
    </div>
  );
}
