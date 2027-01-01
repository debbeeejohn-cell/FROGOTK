// Rechenkern des Netzes (src/bot/net.js) mit SIMD. Alle Zeiger kommen vom Aufrufer.
// Bauen: engine/net.sh (schreibt src/bot/kernel.js)
#include <wasm_simd128.h>
#define H 256 // wie in src/bot/net.js
#define Q 64
typedef v128_t V;
static float h[H] __attribute__((aligned(16))), ah[Q] __attribute__((aligned(16))), s[Q] __attribute__((aligned(16)));
static inline void add(float* a, const float* b, int n) { for(int i = 0; i < n; i += 4) wasm_v128_store(a + i, wasm_f32x4_add(wasm_v128_load(a + i), wasm_v128_load(b + i))); }
static inline void axpy(float* a, const float* b, float x, int n) { V k = wasm_f32x4_splat(x); for(int i = 0; i < n; i += 4) wasm_v128_store(a + i, wasm_f32x4_add(wasm_v128_load(a + i), wasm_f32x4_mul(k, wasm_v128_load(b + i)))); }
static inline void set(float* a, const float* b, int n) { for(int i = 0; i < n; i += 4) wasm_v128_store(a + i, wasm_v128_load(b + i)); }
static inline float reludot(const float* a, const float* b, int n) {
	V z = wasm_f32x4_splat(0), t = z;
	for(int i = 0; i < n; i += 4) t = wasm_f32x4_add(t, wasm_f32x4_mul(wasm_f32x4_max(wasm_v128_load(a + i), z), wasm_v128_load(b + i)));
	return wasm_f32x4_extract_lane(t, 0) + wasm_f32x4_extract_lane(t, 1) + wasm_f32x4_extract_lane(t, 2) + wasm_f32x4_extract_lane(t, 3);
}
/** h = relu(b + Summe E[t] + x N) */
__attribute__((export_name("state"))) void state(const float* E, const float* N, const float* b, const int* t, int nt, const float* x, int nx) {
	set(h, b, H);
	for(int i = 0; i < nt; i++) add(h, E + t[i] * H, H);
	for(int i = 0; i < nx; i++) if(x[i]) axpy(h, N + i * H, x[i], H);
	for(int i = 0; i < H; i += 4) wasm_v128_store(h + i, wasm_f32x4_max(wasm_v128_load(h + i), wasm_f32x4_splat(0)));
}
/** relu(d + h G) . w */
__attribute__((export_name("win"))) float win(const float* G, const float* d, const float* w) {
	set(s, d, Q);
	for(int k = 0; k < H; k++) if(h[k]) axpy(s, G + k * Q, h[k], Q);
	return reludot(s, w, Q);
}
/** in: je Option [Anzahl, Merkmale..., nx Zahlen]; out: je Option relu(c + h A + Summe O[t] + x M) . u */
__attribute__((export_name("options"))) void options(const float* A, const float* O, const float* M, const float* c, const float* u, const int* in, int n, int nx, float* out) {
	set(ah, c, Q);
	for(int k = 0; k < H; k++) if(h[k]) axpy(ah, A + k * Q, h[k], Q);
	while(n--) {
		int nt = *in++;
		set(s, ah, Q);
		for(; nt; nt--) add(s, O + *in++ * Q, Q);
		const float* x = (const float*)in; in += nx;
		for(int i = 0; i < nx; i++) if(x[i]) axpy(s, M + i * Q, x[i], Q);
		*out++ = reludot(s, u, Q);
	}
}
