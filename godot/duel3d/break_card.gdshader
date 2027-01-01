// Eine Hälfte einer annullierten Karte (board.gd, break_card): entsättigt und entlang eines gezackten, roten Risses geteilt.
shader_type spatial;
render_mode unshaded, cull_disabled, depth_test_disabled;

uniform sampler2D picture : source_color, hint_default_white;
uniform vec4 tint : source_color = vec4(1.0);
uniform float half = 1.0;   // 1 = untere, -1 = obere Hälfte
uniform float gray = 0.0;
uniform float crack = 0.0;  // wie weit der Riss schon durch ist, 0..1 von links nach rechts
uniform float alpha = 1.0;

void fragment() {
	float line = mix(0.66, 0.34, UV.x) + (abs(fract(UV.x * 4.5) - 0.5) - 0.25) * 0.09;
	float d = (UV.y - line) * half;
	if (d < 0.0) {
		discard;
	}
	vec3 color = texture(picture, UV).rgb * tint.rgb;
	float light = dot(color, vec3(0.3, 0.59, 0.11));
	color = mix(color, vec3(light * 0.55), gray);
	float edge = smoothstep(0.035, 0.0, d) * step(UV.x, crack);
	ALBEDO = mix(color, vec3(1.0, 0.15, 0.12) * 1.8, edge);
	ALPHA = alpha;
}
