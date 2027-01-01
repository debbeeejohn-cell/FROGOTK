extends SceneTree
# Probekreatur und annullierte Effekte im echten Spielfeld, ohne Fenster:
#   godot --headless --path godot --import   (einmal)
#   godot --headless --path godot --fixed-fps 30 --script res://tests/test_creature.gd
const Board = preload("res://duel3d/board.gd")
const Director = preload("res://duel3d/director.gd")
var failed := 0


func check(ok: bool, label: String) -> void:
	print(("ok      " if ok else "FEHLER  ") + label)
	failed += 0 if ok else 1


func _initialize() -> void:
	await process_frame
	var cam := Camera3D.new()
	root.add_child(cam)
	var board := Board.new()
	root.add_child(board)
	var director := Director.new()
	root.add_child(director)
	director.setup(board, cam)
	board.cards = {"Gross": {"level": 5, "attribute": "FIRE"}, "Klein": {"level": 2}}
	var card := func(n: String) -> Dictionary: return {"name": n, "atk": 1, "def": 1, "down": false, "pos": "atk"}
	var mine = board.place("me", "mz", 2, card.call("Gross"))
	var foe = board.place("bot", "mz", 2, card.call("Gross"))
	var small = board.place("me", "mz", 0, card.call("Klein"))
	for clip in ["Ruhe", "Angriff", "Treffer", "Zerstoerung"]:
		check(mine._clips != null and mine._clips.has_animation(clip), "Kreatur kann " + clip)
	check(not small.act("Angriff") and small._clips == null, "kleine Monster behalten ihr Wappen")
	check(not mine.act("Angriff", 0.0), "Tempo aus: keine Bewegung")

	var spot := {"side": "me", "zone": "mz", "index": 2}
	var target := {"side": "bot", "zone": "mz", "index": 2}
	var home: Vector3 = mine.figure().global_position
	await director._attack({"from": spot, "to": target})
	check(mine.figure().global_position.distance_to(home) < 0.01 and absf(angle_difference(mine.figure().rotation.y, PI)) < 0.01, "steht nach dem Angriff wieder am Platz und schaut zum Gegner")
	check(foe._clips.current_animation == "Treffer", "das Ziel zuckt")

	var children := board.get_child_count()
	await director._negate({"name": "Gross", "side": "me", "zone": "mz", "index": 2})
	await process_frame
	check(board.get_child_count() == children, "annullierte Karte räumt sich weg")

	await director._move({"name": "Gross", "from": target, "to": {"side": "bot", "zone": "gy", "index": 0}, "destroyed": true})
	await create_timer(1.5).timeout
	check(board.view_at("bot", "mz", 2) == null and board.get_child_count() == children - 1, "zerstörte Kreatur und Karte sind weg")
	quit(1 if failed > 0 else 0)
