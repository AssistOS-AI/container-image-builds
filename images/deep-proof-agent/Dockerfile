FROM docker.io/assistos/ploinky-node@sha256:accd925fcbf460c1f4c7a5cd9e2d46539c615bbfad2e896cabb7556d8050a669
# Runtime image of the Deep Proof agent. No application source is copied in: Ploinky mounts the
# private checkout at /code, and the agent's locked box (src/sandbox/locked-box.mjs) runs every
# converter, checker and renderer through Bubblewrap from this image's own /usr/bin and /usr/local/bin.
USER root
ENV DEBIAN_FRONTEND=noninteractive
# bubblewrap and util-linux (unshare): the locked box. poppler-utils: pdftotext. libreoffice-writer-nogui:
# soffice for .docx and .doc. chromium: the browser engine for PDF rendering; the fonts keep text
# conversions and renderings legible. The box binds /etc/fonts, /etc/libreoffice and /etc/chromium.
RUN apt-get update && apt-get install -y --no-install-recommends \
    bubblewrap ca-certificates chromium fonts-dejavu-core fonts-liberation \
    libreoffice-writer-nogui poppler-utils util-linux \
    && rm -rf /var/lib/apt/lists/* /root/.cache /root/.npm

WORKDIR /opt/deep-proof-runtime
COPY sources.lock.json smoke-runtime.mjs ./
USER 1000:1000
