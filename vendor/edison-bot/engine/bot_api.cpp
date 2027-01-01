// Bot-Schnittstelle fuer ygopro-core (AGPL-3.0-or-later, wie der Core).
// Drei Dinge, die der Original-Core nicht hat:
//  1. dump():  kompletter Spielzustand als flaches int32-Feld (schnell genug fuer Millionen Abfragen)
//  2. swap():  tauscht zwei verdeckte Karten samt Zone -> "andere moegliche Welt" (Determinisierung)
//  3. alles liegt im linearen WASM-Speicher -> Spielstand kopieren = Speicher kopieren (siehe src/engine/core.js)
#include <algorithm>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>
#include <emscripten.h>
#include "ocgapi.h"
#include "duel.h"
#include "field.h"
#include "card.h"
#include "effect.h"
#include "interpreter.h"

#define API extern "C" EMSCRIPTEN_KEEPALIVE

namespace {
struct CardRow { OCG_CardData d; std::vector<uint16_t> sets; };
std::unordered_map<uint32_t, CardRow> g_cards;
std::unordered_map<std::string, std::pair<const char*, int>> g_scripts; // Text liegt fest hinter dem Stapel, siehe loadEngine
std::string g_log;
duel* D = nullptr;
std::vector<int32_t> g_out;

void read_card(void*, uint32_t code, OCG_CardData* out) {
	auto it = g_cards.find(code);
	if(it == g_cards.end()) { std::memset(out, 0, sizeof *out); return; }
	*out = it->second.d;
	out->setcodes = it->second.sets.data();
}
int read_script(void*, OCG_Duel d, const char* name) {
	auto it = g_scripts.find(name);
	if(it == g_scripts.end()) return 0;
	return OCG_LoadScript(d, it->second.first, (uint32_t)it->second.second, name);
}
void log_handler(void*, const char* s, int) { if(g_log.size() < 20000) { g_log += s; g_log += '\n'; } }

inline void put(int32_t v) { g_out.push_back(v); }

void put_card(card* c) {
	const bool mz = c->current.location == LOCATION_MZONE;
	const bool on = mz || c->current.location == LOCATION_SZONE;
	put((int32_t)c->cardid);
	put((int32_t)c->data.code);
	put(c->owner);
	put(c->current.controler);
	put(c->current.location);
	put((int32_t)c->current.sequence);
	put((int32_t)c->current.position);
	put(mz ? c->get_attack() : c->data.attack);
	put(mz ? c->get_defense() : c->data.defense);
	put((int32_t)(mz ? c->get_level() : c->data.level));
	put((int32_t)c->data.type);
	put((int32_t)c->status);
	put(on ? (int32_t)c->turnid : 0);
	put(c->equiping_target ? (int32_t)c->equiping_target->cardid : -1);
	int cnt = 0;
	for(auto& k : c->counters) cnt += k.second[0] + k.second[1];
	put(cnt);
	put(c->attack_announce_count);
}
// Verweist noch etwas auf genau diese Karte? Auf dem Feld immer anzunehmen: Angriffsziel, offene Auswahl und Lua-Gruppen halten
// Zeiger. Ein Platztausch liesse sie auf eine Karte im Deck zeigen; bot_recode schreibt solche Karten an Ort und Stelle um.
bool bound(card* c) {
	return (c->current.location & LOCATION_ONFIELD) || !c->relations.empty() || !c->relate_effect.empty() || c->equiping_target || !c->equiping_cards.empty()
		|| !c->effect_target_cards.empty() || !c->effect_target_owner.empty() || !c->xyz_materials.empty()
		|| c->get_status(STATUS_CHAINING | STATUS_SUMMONING | STATUS_SPSUMMON_STEP);
}
card** slot_of(card* c) {
	auto& p = D->game_field->player[c->current.controler];
	auto s = c->current.sequence;
	switch(c->current.location) {
	case LOCATION_MZONE: return &p.list_mzone[s];
	case LOCATION_SZONE: return &p.list_szone[s];
	case LOCATION_HAND: return &p.list_hand[s];
	case LOCATION_DECK: return &p.list_main[s];
	case LOCATION_EXTRA: return &p.list_extra[s];
	}
	return nullptr;
}
}

// Extra-Deck-Synchro ohne passende Stufensumme (genau 1 offener Empfaenger + mind. 1 anderes offenes Monster)?
// Gilt fuer diesen Kartenpool: keine Karte mit abweichender Synchro-Stufe oder Material von der Hand.
bool bot_no_synchro(card* c, uint8_t p) {
	if(c->current.location != LOCATION_EXTRA || !(c->data.type & TYPE_SYNCHRO)) return false;
	uint32_t want = c->data.level; uint32_t sums = 1; int tuners[5], nt = 0;
	bool other = false; uint32_t reach = 0;
	for(auto* m : D->game_field->player[p].list_mzone) {
		if(!m || !m->is_position(POS_FACEUP)) continue;
		uint32_t lv = m->get_level();
		if(m->get_type() & TYPE_TUNER) { if(nt < 5) tuners[nt++] = lv; }
		else if(lv && lv < 13) { other = true; reach |= sums << lv; sums |= sums << lv; }
	}
	if(!other) return true;
	for(int i = 0; i < nt; ++i) if((uint32_t)tuners[i] < want && ((reach >> (want - tuners[i])) & 1)) return false;
	return true;
}

API void* bot_alloc(int n) { return malloc(n); }
API void bot_free(void* p) { free(p); }

// row: code alias type level attribute race_lo race_hi atk def nsets sets...
API void bot_add_card(const int32_t* r) {
	CardRow row;
	std::memset(&row.d, 0, sizeof row.d);
	row.d.code = r[0]; row.d.alias = r[1]; row.d.type = r[2]; row.d.level = r[3]; row.d.attribute = r[4];
	row.d.race = (uint64_t)(uint32_t)r[5] | ((uint64_t)(uint32_t)r[6] << 32);
	row.d.attack = r[7]; row.d.defense = r[8];
	for(int i = 0; i < r[9]; ++i) row.sets.push_back((uint16_t)r[10 + i]);
	row.sets.push_back(0);
	g_cards[r[0]] = std::move(row);
}
API void bot_add_script(const char* name, const char* src, int len) { g_scripts[name] = { src, len }; }

API int bot_create(const uint32_t* seed, uint32_t flags_lo, uint32_t flags_hi, int lp, int hand, int draw) {
	if(D) { OCG_DestroyDuel(D); D = nullptr; }
	OCG_DuelOptions o;
	std::memset(&o, 0, sizeof o);
	for(int i = 0; i < 4; ++i) o.seed[i] = ((uint64_t)seed[2 * i] << 32) | seed[2 * i + 1];
	o.flags = ((uint64_t)flags_hi << 32) | flags_lo;
	o.team1 = o.team2 = OCG_Player{ (uint32_t)lp, (uint32_t)hand, (uint32_t)draw };
	o.cardReader = read_card; o.scriptReader = read_script; o.logHandler = log_handler;
	OCG_Duel d = nullptr;
	int r = OCG_CreateDuel(&d, &o);
	D = static_cast<duel*>(d);
	if(r) return r;
	for(auto name : { "constant.lua", "utility.lua" }) if(!read_script(nullptr, D, name)) return 100;
	return 0;
}
API void bot_new_card(int team, uint32_t code, int con, int loc, int seq, int pos) {
	OCG_NewCardInfo i{ (uint8_t)team, 0, code, (uint8_t)con, (uint32_t)loc, (uint32_t)seq, (uint32_t)pos };
	OCG_DuelNewCard(D, &i);
}
API void bot_start() { OCG_StartDuel(D); }
API int bot_process() { return OCG_DuelProcess(D); }
API int bot_msg_len() { return (int)D->buff.size(); }
API void* bot_msg_ptr() { return D->buff.data(); }
API void bot_respond(const void* p, int n) { OCG_DuelSetResponse(D, p, n); }
API const char* bot_log() { return g_log.c_str(); }
API void bot_log_clear() { g_log.clear(); }
API void bot_gc(int mode) { // 0 = aus (Simulation), 1 = an, 2 = einmal voll aufraeumen
	lua_State* L = D->lua->lua_state;
	if(mode == 0) lua_gc(L, LUA_GCSTOP, 0);
	else if(mode == 1) lua_gc(L, LUA_GCRESTART, 0);
	else lua_gc(L, LUA_GCCOLLECT, 0);
}
API void bot_reseed(uint32_t a, uint32_t b) {
	uint64_t x = ((uint64_t)a << 32) | b;
	auto mix = [&x]() { x += 0x9e3779b97f4a7c15ull; uint64_t z = x; z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull; z = (z ^ (z >> 27)) * 0x94d049bb133111ebull; return z ^ (z >> 31); };
	RNG::Xoshiro256StarStar::StateType s;
	for(auto& v : s) v = mix();
	D->random = RNG::Xoshiro256StarStar(s);
}
// Kopf (24 ints), dann Karten (16 ints), dann Kette (6 ints je Glied). withDeck: auch Decks/Extra Decks
API int32_t* bot_dump(int withDeck) {
	auto& f = *D->game_field;
	g_out.clear();
	g_out.resize(24, 0);
	int n = 0;
	for(int p = 0; p < 2; ++p) {
		auto& pl = f.player[p];
		for(auto* c : pl.list_mzone) if(c) { put_card(c); ++n; }
		for(auto* c : pl.list_szone) if(c) { put_card(c); ++n; }
		for(auto* c : pl.list_hand) { put_card(c); ++n; }
		for(auto* c : pl.list_grave) { put_card(c); ++n; }
		for(auto* c : pl.list_remove) { put_card(c); ++n; }
		if(withDeck) {
			for(auto* c : pl.list_extra) { put_card(c); ++n; }
			for(auto* c : pl.list_main) { put_card(c); ++n; }
		}
		g_out[4 + p] = pl.lp;
		g_out[6 + p] = (int)pl.list_main.size();
		g_out[8 + p] = (int)pl.list_extra.size();
		g_out[10 + p] = f.core.summon_count[p];
	}
	int nc = 0;
	for(auto& ch : f.core.current_chain) {
		auto* h = ch.triggering_effect->get_handler();
		put((int32_t)h->data.code); put(ch.triggering_player); put((int32_t)h->cardid);
		put((int32_t)(uint32_t)ch.triggering_effect->description); put((int32_t)ch.triggering_location);
		put((int32_t)ch.flag);
		++nc;
	}
	g_out[0] = f.infos.turn_id; g_out[1] = f.infos.turn_player; g_out[2] = f.infos.phase; g_out[3] = n;
	g_out[12] = nc;
	g_out[13] = f.core.attacker ? (int)f.core.attacker->cardid : -1;
	g_out[14] = f.core.attack_target ? (int)f.core.attack_target->cardid : -1;
	g_out[15] = f.core.extra_summon[0]; g_out[16] = f.core.extra_summon[1];
	return g_out.data();
}
API int bot_dump_len() { return (int)g_out.size(); }
// Kartenidentitaeten tauschen: c1 steht danach dort, wo c2 stand, und umgekehrt. 0 = nicht moeglich
API int bot_swap(int id1, int id2) {
	card *a = nullptr, *b = nullptr;
	auto& f = *D->game_field;
	for(auto& pl : f.player)
		for(auto* list : { &pl.list_mzone, &pl.list_szone, &pl.list_hand, &pl.list_main, &pl.list_extra })
			for(auto* c : *list) if(c) { if((int)c->cardid == id1) a = c; if((int)c->cardid == id2) b = c; }
	if(!a || !b || a == b) return 0;
	if(a->owner != b->owner || bound(a) || bound(b)) return 0;
	for(auto* c : { a, b }) if((c->current.location & LOCATION_ONFIELD) && (c->current.position & POS_FACEUP)) return 0;
	card** sa = slot_of(a); card** sb = slot_of(b);
	if(!sa || !sb) return 0;
	a->cancel_field_effect(); b->cancel_field_effect();
	*sa = b; *sb = a;
	std::swap(a->current.controler, b->current.controler);
	std::swap(a->current.location, b->current.location);
	std::swap(a->current.sequence, b->current.sequence);
	std::swap(a->current.position, b->current.position);
	std::swap(a->current.reason, b->current.reason);
	std::swap(a->current.reason_player, b->current.reason_player);
	std::swap(a->current.reason_card, b->current.reason_card);
	std::swap(a->current.reason_effect, b->current.reason_effect);
	std::swap(a->previous.location, b->previous.location);
	std::swap(a->previous.controler, b->previous.controler);
	std::swap(a->previous.position, b->previous.position);
	std::swap(a->previous.sequence, b->previous.sequence);
	std::swap(a->status, b->status);
	std::swap(a->summon, b->summon);
	std::swap(a->fieldid, b->fieldid);
	std::swap(a->fieldid_r, b->fieldid_r);
	std::swap(a->turnid, b->turnid);
	a->apply_field_effect(); b->apply_field_effect();
	return 1;
}
// Verdeckte Karte id1 durch eine neue Karte mit anderem Passcode ersetzen (Gegner koennte ein anderes Deck spielen).
// Rueckgabe: neue Karten-id oder -1
API int bot_recode(int id1, uint32_t code) {
	card* a = nullptr;
	auto& f = *D->game_field;
	for(auto& pl : f.player)
		for(auto* list : { &pl.list_mzone, &pl.list_szone, &pl.list_hand, &pl.list_main, &pl.list_extra })
			for(auto* c : *list) if(c && (int)c->cardid == id1) a = c;
	if(!a || a->get_status(STATUS_CHAINING | STATUS_SUMMONING | STATUS_SPSUMMON_STEP)) return -1;
	if(bound(a)) { // z. B. Ziel eines laufenden Effekts: Karte an Ort und Stelle umschreiben, Beziehungen bleiben
		if((a->current.location & LOCATION_ONFIELD) && (a->current.position & POS_FACEUP)) return -1;
		a->cancel_field_effect();
		while(!a->indexer.empty()) a->remove_effect(a->indexer.begin()->first);
		a->data = D->read_card(code); a->data.code = code;
		lua_State* L = D->lua->current_state;
		lua_rawgeti(L, LUA_REGISTRYINDEX, a->ref_handle);
		D->lua->load_card_script(code);
		lua_setmetatable(L, -2); lua_pop(L, 1);
		a->set_status(STATUS_INITIALIZING, TRUE);
		D->lua->add_param<LuaParam::CARD>(a);
		D->lua->call_card_function(a, "initial_effect", 1, 0, !(a->data.type & TYPE_NORMAL));
		a->set_status(STATUS_INITIALIZING, FALSE);
		a->apply_field_effect();
		return id1;
	}
	const auto off = f.core.shuffle_check_disabled;
	f.core.shuffle_check_disabled = TRUE;
	OCG_NewCardInfo i{ a->owner, 0, code, a->owner, LOCATION_DECK, 0, POS_FACEDOWN_DEFENSE };
	OCG_DuelNewCard(D, &i);
	card* b = nullptr;
	for(auto* list : { &f.player[a->owner].list_main, &f.player[a->owner].list_extra })
		for(auto* c : *list) if(!b || c->cardid > b->cardid) b = c;
	int ok = bot_swap(id1, (int)b->cardid);
	card* gone = ok ? a : b;
	gone->cancel_field_effect();
	f.remove_card(gone);
	gone->current.location = 0; gone->current.controler = PLAYER_NONE;
	f.core.shuffle_check_disabled = off;
	return ok ? (int)b->cardid : -1;
}
// Deck eines Spielers still mischen (ohne Nachricht, ohne Ereignis)
API void bot_shuffle_deck(int p) {
	auto& l = D->game_field->player[p].list_main;
	std::stable_sort(l.begin(), l.end(), [](card* a, card* b) { return a->data.code < b->data.code; }); // Ergebnis haengt so nicht von der wahren Reihenfolge ab
	for(int i = 0; i + 1 < (int)l.size(); ++i) std::swap(l[i], l[D->get_next_integer(i, (int)l.size() - 1)]);
	for(size_t i = 0; i < l.size(); ++i) l[i]->current.sequence = (uint32_t)i;
}
API void bot_set_lp(int a, int b) { D->game_field->player[0].lp = a; D->game_field->player[1].lp = b; }
