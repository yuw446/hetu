/* Pure Data for a Pd card (../../desk/pd-worklet.js): libpd, one patch at a time, driven from JavaScript.
 * What Pd says (a value for a socket, a line for its console) goes to the two functions JavaScript gives in. */
#include <emscripten.h>
#include <stdlib.h>
#include "z_libpd.h"
#include "m_pd.h"

/* No network, whatever a patch asks for: [netsend] and the like aren't built in (build.sh leaves x_net.c out). */
void x_net_setup(void) {}
/* [pd~] runs another Pd beside this one, which a browser can't. */
void pd_tilde_setup(void) {}

EM_JS(void, js_value, (const char *to, float value), { Module.said(UTF8ToString(to), value); });
EM_JS(void, js_bang, (const char *to), { Module.said(UTF8ToString(to), null); });
EM_JS(void, js_print, (const char *text), { Module.printed(UTF8ToString(text)); });

static void on_list(const char *to, int n, t_atom *list) { if (n && list->a_type == A_FLOAT) js_value(to, atom_getfloat(list)); else js_bang(to); }
static void on_symbol(const char *to, const char *s) { js_bang(to); }
static void on_message(const char *to, const char *what, int n, t_atom *list) { js_bang(to); }

static void *patch = 0;
static float *in = 0, *out = 0;

EMSCRIPTEN_KEEPALIVE int hetu_start(int rate, int frames) {
  libpd_set_printhook(js_print);
  libpd_set_floathook(js_value);
  libpd_set_banghook(js_bang);
  libpd_set_listhook(on_list);
  libpd_set_symbolhook(on_symbol);
  libpd_set_messagehook(on_message);
  if (libpd_init()) return 0;
  if (libpd_init_audio(2, 2, rate)) return 0;
  in = calloc(frames * 2, sizeof(float)); out = calloc(frames * 2, sizeof(float));
  libpd_start_message(1); libpd_add_float(1); libpd_finish_message("pd", "dsp");
  return in && out;
}
EMSCRIPTEN_KEEPALIVE float *hetu_in(void) { return in; }
EMSCRIPTEN_KEEPALIVE float *hetu_out(void) { return out; }
EMSCRIPTEN_KEEPALIVE int hetu_open(const char *name, const char *dir) {
  if (patch) libpd_closefile(patch);
  libpd_clear_search_path(); libpd_add_to_search_path(dir); libpd_add_to_search_path("/extra");
  patch = libpd_openfile(name, dir);
  return !!patch;
}
EMSCRIPTEN_KEEPALIVE void hetu_run(int ticks) { libpd_process_float(ticks, in, out); }
