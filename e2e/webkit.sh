#!/bin/sh
# Playwright's own WebKit launcher overwrites LD_LIBRARY_PATH, so on a machine without WebKit's system libraries this
# starts the same browser with WEBKIT_LIBS (see playwright.config.ts) added. WEBKIT_DIR is Playwright's webkit folder.
B="$WEBKIT_DIR/minibrowser-wpe"
export WEBKIT_EXEC_PATH="$B/bin" WEBKIT_INJECTED_BUNDLE_PATH="$B/lib" WEBKIT_INSPECTOR_RESOURCES_PATH="$B/share"
export WEBKIT_FORCE_COMPLEX_TEXT=1 LD_LIBRARY_PATH="$B/lib:$B/sys/lib:$WEBKIT_LIBS"
exec "$B/bin/MiniBrowser" "$@"
