/**
 * Mathiverse form embed bridge — include once per host page.
 * Passes landing URL, referrer, and UTM params to embedded /f/ form iframes via postMessage.
 */
(function () {
  "use strict";

  if (typeof window === "undefined") return;
  if (window.__mathiverseEmbed && window.__mathiverseEmbed.initialized) {
    return;
  }

  var REQUEST = "mathiverse_form_attribution_request";
  var MESSAGE = "form_attribution";
  var REDIRECT = "mathiverse_form_redirect";
  var SOURCE = "mathiverse_embed";
  var VERSION = "1";
  var MAX_LEN = 2048;
  var UTM_KEYS = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "utm_creative_format",
    "utm_marketing_tactic",
  ];

  function truncate(value) {
    return String(value).slice(0, MAX_LEN);
  }

  function isFormIframe(frame) {
    if (!frame || frame.tagName !== "IFRAME") return false;
    if (frame.getAttribute("data-mathiverse-form") === "embed") return true;

    var src = frame.getAttribute("src") || "";
    if (!src) return false;

    try {
      var parsed = new URL(src, window.location.href);
      return /\/f\/[^/?#]+/.test(parsed.pathname);
    } catch (err) {
      return /\/f\/[^/?#]+/.test(src);
    }
  }

  function isValidRedirectUrl(url) {
    if (!url || typeof url !== "string") return false;
    try {
      var parsed = new URL(url.trim());
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (err) {
      return false;
    }
  }

  function isFormIframeWindow(source) {
    if (!source) return false;
    var frames = document.querySelectorAll("iframe");
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].contentWindow === source && isFormIframe(frames[i])) {
        return true;
      }
    }
    return false;
  }

  function collectAttribution() {
    try {
      var pageUrl = new URL(window.location.href);
      pageUrl.hash = "";
      var landing = truncate(pageUrl.toString());
      var payload = {
        type: MESSAGE,
        source: SOURCE,
        version: VERSION,
        landing_url: landing,
        embed_source: landing,
      };

      if (document.referrer) {
        payload.referrer = truncate(document.referrer);
      }

      var params = new URLSearchParams(window.location.search);
      UTM_KEYS.forEach(function (key) {
        var value = params.get(key);
        if (value && String(value).trim()) {
          payload[key] = truncate(String(value).trim());
        }
      });

      return payload;
    } catch (err) {
      return null;
    }
  }

  function postToWindow(target, payload, origin) {
    if (!target) return;
    try {
      target.postMessage(payload, origin || "*");
    } catch (err) {
      /* ignore cross-origin failures */
    }
  }

  function pushToFormIframes(basePayload) {
    var payload = basePayload || collectAttribution();
    if (!payload) return;

    document.querySelectorAll("iframe").forEach(function (frame) {
      if (!isFormIframe(frame)) return;
      postToWindow(frame.contentWindow, payload);
    });
  }

  function replyToRequest(event) {
    var payload = collectAttribution();
    if (!payload || !event.source) return;

    var reply = Object.assign({}, payload);
    var data = event.data || {};

    if (data.formId) reply.formId = data.formId;
    if (data.requestId) reply.requestId = data.requestId;

    postToWindow(event.source, reply, event.origin);
  }

  function onMessage(event) {
    var data = event.data;
    if (!data || typeof data !== "object") return;

    if (
      data.type === REDIRECT &&
      data.source === SOURCE &&
      isFormIframeWindow(event.source)
    ) {
      if (isValidRedirectUrl(data.url)) {
        window.location.replace(data.url);
      }
      return;
    }

    if (data.type === REQUEST) {
      replyToRequest(event);
      if (window.parent !== window) {
        postToWindow(window.parent, data);
      }
      return;
    }

    if (data.type === MESSAGE && data.source === SOURCE) {
      pushToFormIframes(data);
      if (window.parent !== window) {
        postToWindow(window.parent, data);
      }
    }
  }

  function schedulePush() {
    pushToFormIframes();
  }

  window.addEventListener("message", onMessage);

  if (document.readyState === "complete") {
    schedulePush();
  } else {
    window.addEventListener("load", schedulePush);
  }

  window.setTimeout(schedulePush, 250);
  window.setTimeout(schedulePush, 1000);

  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    var observer = new MutationObserver(function () {
      schedulePush();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  window.__mathiverseEmbed = {
    initialized: true,
    version: VERSION,
    push: schedulePush,
  };
})();

