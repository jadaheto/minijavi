// Que recorte toca en cada momento: parpadeo, mirada, cejas, sonrisa, reacciones, el animo de reposo y la boca que dicta el servidor.
// Es la misma logica de public/js/cara2d.js (createMind), sin el vaiven de la cabeza: mover toda la cara obliga a
// redibujar la pantalla completa en cada cuadro y eso hay que medirlo con la placa en la mano.
#include <string.h>
#include "esp_random.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "app.h"

static float rnd(float a, float b) { return a + (b - a) * (esp_random() / 4294967296.0f); }

// ---------- boca que manda el servidor: [milisegundo, cuadro] ----------
#define KEYS 2048
static struct { uint32_t ms; int16_t frame; } keys[KEYS];
static int k_head, k_count, k_last = -2;
static portMUX_TYPE k_lock = portMUX_INITIALIZER_UNLOCKED;

void mouth_reset(void) { taskENTER_CRITICAL(&k_lock); k_head = 0; k_count = 0; k_last = -2; taskEXIT_CRITICAL(&k_lock); }

void mouth_add(uint32_t ms, int frame)
{
    taskENTER_CRITICAL(&k_lock);
    if (k_count == KEYS) { k_head = (k_head + 1) % KEYS; k_count--; } // respuesta larguisima: se pierde lo mas viejo
    int i = (k_head + k_count) % KEYS; keys[i].ms = ms; keys[i].frame = (int16_t)frame; k_count++;
    taskEXIT_CRITICAL(&k_lock);
}

int mouth_at(uint32_t ms)
{
    taskENTER_CRITICAL(&k_lock);
    while (k_count > 0 && keys[k_head].ms <= ms) { k_last = keys[k_head].frame; k_head = (k_head + 1) % KEYS; k_count--; }
    int out = k_last;
    taskEXIT_CRITICAL(&k_lock);
    return out;
}

// ---------- animo de reposo ----------
// Cuando nadie le habla, la cara tiene un animo segun la hora y lo que pasa, y cada tanto hace algo pequeño (un guiño, un
// bostezo...), como una mascota. Solo actua en reposo (ST_IDLE, ST_NOWIFI, ST_CONNECTING); nunca toca la escucha, el habla
// ni la boca que dicta el servidor. Estas listas estan IGUALES en public/js/cara2d.js (la verificacion las compara).
// Animos, en orden de prioridad: gana el primero que se cumpla.
static const char *const MOODS[] = { "dormido", "buscando", "cansado", "preocupado", "atento", "contento", "sonoliento", "despertando", "tranquilo" };
enum { M_DORMIDO, M_BUSCANDO, M_CANSADO, M_PREOCUPADO, M_ATENTO, M_CONTENTO, M_SONOLIENTO, M_DESPERTANDO, M_TRANQUILO, M_FUERA, M_REACCION };
// Acciones al azar y cuanto dura cada una (segundos; ninguna pasa de 3).
static const struct { const char *name; float dur; } ACTIONS[] = { { "guino", 0.9f }, { "bostezo", 2.6f }, { "fijo", 2.5f }, { "tararear", 2.8f }, { "lados", 2.4f } };
enum { A_NONE = -1, A_GUINO, A_BOSTEZO, A_FIJO, A_TARAREAR, A_LADOS, A_COUNT };
// Que acciones se permiten en cada animo (los que no estan aqui, ninguna).
static const struct { const char *mood, *actions; } ALLOWED[] = {
    { "cansado", "bostezo,lados" },
    { "preocupado", "guino,bostezo,fijo,lados" },
    { "contento", "guino,bostezo,fijo,tararear,lados" },
    { "sonoliento", "bostezo,lados" },
    { "despertando", "guino,bostezo,fijo,tararear,lados" },
    { "tranquilo", "guino,bostezo,fijo,tararear,lados" },
};
#define NAP_AFTER 20        // de noche, segundos sin tocarla para quedarse dormido (el reloj de reposo sale a los 45)
#define ACT_EVERY_MIN 20    // cada cuanto hace una accion al azar
#define ACT_EVERY_MAX 60

// Lo que se sabe: lo pone el programa principal (avisos, servicios, bateria); la hora llega con cada cuadro.
static volatile bool ctx_notice, ctx_down, ctx_lead, ctx_tired, touched, screen_on = true;
void mind_context(bool notice, bool down, bool lead, bool tired) { ctx_notice = notice; ctx_down = down; ctx_lead = lead; ctx_tired = tired; }
void mind_touch(void) { touched = true; }
void mind_screen(bool on) { screen_on = on; }

/** El animo de reposo. `hour`: 0-23 en hora local, -1 = no se sabe. `untouched`: segundos sin tocarla. */
static int rest_mood(int hour, bool nowifi, float untouched)
{
    bool night = hour >= 22 || (hour >= 0 && hour < 6);
    if (night && untouched >= NAP_AFTER) return M_DORMIDO;
    if (nowifi) return M_BUSCANDO;
    if (ctx_tired) return M_CANSADO;
    if (ctx_down) return M_PREOCUPADO;
    if (ctx_notice) return M_ATENTO;
    if (ctx_lead) return M_CONTENTO;
    if (night) return M_SONOLIENTO;
    if (hour >= 6 && hour < 9) return M_DESPERTANDO;
    return M_TRANQUILO;
}

/** Elige una accion permitida en ese animo que no sea la anterior; A_NONE si no hay. */
static int pick_action(int mood, int last)
{
    const char *list = NULL; int can[A_COUNT], n = 0;
    if (mood > M_TRANQUILO) return A_NONE;
    for (size_t i = 0; i < sizeof(ALLOWED) / sizeof(ALLOWED[0]); i++) if (!strcmp(ALLOWED[i].mood, MOODS[mood])) list = ALLOWED[i].actions;
    if (!list) return A_NONE;
    for (int a = 0; a < A_COUNT; a++) if (a != last && strstr(list, ACTIONS[a].name)) can[n++] = a;
    return n ? can[esp_random() % (uint32_t)n] : A_NONE;
}

// ---------- gestos ----------
static float clock_s, blink_at = 2.0f, blink_t = -1.0f, gaze_at, brow_pulse, expr_t;
static char expr[16];
static const char *gaze = "frente";
static app_state_t last_state = ST_BOOT;
static float untouched, act_t, act_at = 30.0f, start_at, start_t = -1.0f, nod_at, nod_t = -1.0f;
static int act = A_NONE, last_act = A_NONE, was_mood = -1, yawn_day = -1;

void mind_react(const char *name) { strlcpy(expr, name ? name : "", sizeof(expr)); expr_t = 0; }
void mind_raise_brows(void) { brow_pulse = 0.45f; }
static bool is(const char *name) { return strcmp(expr, name) == 0; }

void mind_tick(int dt_ms, int64_t local_s, bool visible)
{
    float dt = dt_ms / 1000.0f;
    app_state_t st = app_state();
    bool away = st == ST_AWAY, resting = st == ST_IDLE || st == ST_NOWIFI || st == ST_CONNECTING;
    if (resting && !screen_on) return; // con la pantalla apagada no se anima nada
    clock_s += dt;
    if (st != last_state) { last_state = st; gaze_at = 0; }
    if (expr[0]) { expr_t += dt; if (expr_t >= 2.8f) expr[0] = 0; }
    int hour = local_s > 0 ? (int)((local_s % 86400) / 3600) : -1, day = (int)(local_s / 86400);

    // Un toque: ya no esta "sin tocar" y, si es el primero de la mañana (6 a 9), bosteza mientras se conecta.
    if (touched) {
        touched = false; untouched = 0;
        if (resting && hour >= 6 && hour < 9 && day != yawn_day) { yawn_day = day; act = last_act = A_BOSTEZO; act_t = 0; }
    }
    // Animo de reposo y accion al azar (solo en reposo; una reaccion o salir del reposo cortan la accion).
    if (resting) untouched += dt; else untouched = 0;
    int mood = !resting ? M_FUERA : expr[0] ? M_REACCION : rest_mood(hour, st == ST_NOWIFI, untouched);
    if (mood == M_FUERA || mood == M_REACCION || mood == M_DORMIDO) { act = A_NONE; if (!resting) act_at = clock_s + rnd(ACT_EVERY_MIN, ACT_EVERY_MAX); }
    if (act != A_NONE) { act_t += dt; if (act_t >= ACTIONS[act].dur) { act = A_NONE; act_at = clock_s + rnd(ACT_EVERY_MIN, ACT_EVERY_MAX); } }
    else if (resting && visible && clock_s >= act_at) {
        int a = pick_action(mood, last_act); // nunca la misma dos veces seguidas
        if (a != A_NONE) { act = last_act = a; act_t = 0; } else act_at = clock_s + rnd(ACT_EVERY_MIN, ACT_EVERY_MAX);
    }
    if (mood != was_mood) { was_mood = mood; start_at = clock_s + rnd(8, 14); start_t = -1; nod_at = clock_s + rnd(3, 6); nod_t = -1; }

    // Ojos: parpadeo irregular (a veces doble); la mirada se va a un lado al pensar o al esperar.
    const char *eyes = NULL;
    if (blink_t < 0 && clock_s >= blink_at) blink_t = 0;
    if (blink_t >= 0) {
        blink_t += dt; eyes = blink_t < 0.04f ? "medio" : blink_t < 0.11f ? "cerrados" : "medio";
        if (blink_t >= 0.15f) { blink_t = -1; eyes = NULL; blink_at = clock_s + (rnd(0, 1) < 0.18f ? rnd(0.12f, 0.25f) : rnd(1.8f, 5.5f)); }
    }
    if (clock_s >= gaze_at) {
        if (mood == M_BUSCANDO) { gaze_at = clock_s + rnd(0.7f, 1.5f); gaze = !strcmp(gaze, "izquierda") ? "derecha" : "izquierda"; } // busca la red a un lado y al otro
        else {
            gaze_at = clock_s + rnd(0.9f, 2.8f);
            gaze = st == ST_THINKING ? "pensando" : resting ? (rnd(0, 1) < 0.45f ? "frente" : rnd(0, 1) < 0.5f ? "izquierda" : "derecha") : "frente";
        }
    }
    bool startled = false, perked = false;
    if (away) eyes = "cerrados";
    else if (mood == M_DORMIDO) { // duerme; de vez en cuando se sobresalta: abre los ojos de golpe y se le vuelven a cerrar
        if (start_t < 0 && clock_s >= start_at) { start_t = 0; start_at = clock_s + rnd(25, 60); }
        if (start_t >= 0) { start_t += dt; startled = start_t < 0.45f; eyes = startled ? "frente" : "medio"; if (start_t >= 0.8f) start_t = -1; } else eyes = "cerrados";
    }
    else if (act == A_GUINO) eyes = act_t >= 0.12f && act_t < 0.62f ? "guino" : "frente";
    else if (act == A_BOSTEZO && act_t < 2.3f) eyes = act_t < 0.3f || act_t >= 2.0f ? "medio" : "cerrados";
    else if (!eyes) {
        if (act == A_FIJO) eyes = "frente";
        else if (act == A_LADOS) eyes = act_t < 0.9f ? "izquierda" : act_t < 1.8f ? "derecha" : "frente";
        else if (expr[0]) eyes = is("risa") ? "medio" : is("pensativo") ? "pensando" : gaze;
        else if (mood == M_ATENTO) eyes = "arriba"; // hacia donde salio la tarjeta
        else if (mood == M_CANSADO) eyes = "medio";
        else if (mood == M_SONOLIENTO) { // parpados a medias; cada tanto se le cierran y se despabila
            if (nod_t < 0 && clock_s >= nod_at) { nod_t = 0; nod_at = clock_s + rnd(4, 9); }
            if (nod_t >= 0) { nod_t += dt; perked = nod_t >= 0.7f; eyes = perked ? "frente" : "cerrados"; if (nod_t >= 1.0f) nod_t = -1; } else eyes = "medio";
        }
        else eyes = gaze;
    }

    // Cejas: pulso al empezar a hablar, algo arriba al escuchar, las de cada reaccion y las del animo de reposo.
    brow_pulse = brow_pulse > dt ? brow_pulse - dt : 0;
    const char *brows = "reposo";
    if (is("sorpresa") || is("celebracion")) brows = "arriba2";
    else if (is("pena")) brows = "tristes";
    else if (is("pensativo")) brows = "ceno";
    else if (is("alegria") || is("despedida") || is("dinero")) brows = "arriba1";
    else if (brow_pulse > 0.2f) brows = "arriba2";
    else if (brow_pulse > 0 || st == ST_LISTENING) brows = "arriba1";
    else if (startled) brows = "arriba2";
    else if (perked || act == A_GUINO || act == A_TARAREAR || (act == A_BOSTEZO && act_t < 2.3f)) brows = "arriba1";
    else if (mood == M_BUSCANDO) brows = "tristes";
    else if (mood == M_PREOCUPADO) brows = "ceno";
    else if (mood == M_ATENTO) brows = "arriba1";

    // Boca: primero lo que se esta diciendo (lo dicta el servidor); si no habla, el gesto de la reaccion, la accion o el animo.
    int mouth = -1;
    if (st == ST_SPEAKING && audio_playing()) { int m = mouth_at(audio_clock_ms()); if (m >= 0) mouth = m; }
    if (mouth < 0) {
        static const char *const HUM[] = { "u1", "o1", "u1", "p1" };
        const char *name = "reposo";
        if (is("pena")) name = "triste";
        else if (is("sorpresa")) name = "o1";
        else if (is("alegria") || is("risa") || is("celebracion") || is("despedida") || is("dinero")) name = "sonrisa2";
        else if (act == A_BOSTEZO) name = act_t < 0.3f ? "bostezo1" : act_t < 1.9f ? "bostezo2" : act_t < 2.3f ? "bostezo1" : "reposo";
        else if (act == A_TARAREAR) name = act_t < 2.6f ? HUM[(int)(act_t / 0.22f) % 4] : "sonrisa1"; // sin sonido
        else if (act == A_GUINO || act == A_FIJO || mood == M_CONTENTO) name = "sonrisa2";
        else if (mood == M_DORMIDO || mood == M_BUSCANDO || mood == M_CANSADO || mood == M_PREOCUPADO || mood == M_SONOLIENTO) name = "reposo";
        else if (st == ST_LISTENING || resting) name = "sonrisa1";
        mouth = face_frame(FACE_MOUTH, name);
    }
    face_show(FACE_BROWS, face_frame(FACE_BROWS, brows));
    face_show(FACE_EYES, face_frame(FACE_EYES, eyes));
    face_show(FACE_MOUTH, mouth);
}
