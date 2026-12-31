import sqlite3

from sensing.streamer import Streamer, TimedAction


def _create_observations(db_path) -> None:
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "CREATE TABLE observations "
            "(id INTEGER PRIMARY KEY, content TEXT, content_type TEXT, "
            "created_at DATETIME DEFAULT '2026-12-30 23:38:34')"
        )
        connection.executemany(
            "INSERT INTO observations (id, content, content_type) VALUES (?, ?, ?)",
            [
                (1, "first input", "input_text"),
                (2, "screenshot", "input_image"),
                (3, "second input", "input_text"),
            ],
        )


def test_load_new_actions_filters_by_cursor_and_content_type(tmp_path) -> None:
    db_path = tmp_path / "actions.db"
    _create_observations(db_path)
    streamer = Streamer(str(db_path), str(tmp_path / "screens"))
    streamer._last_processed_id = 1

    actions, observation_ids = streamer._load_new_actions_from_db()

    assert actions == [TimedAction("second input", 1798673914)]
    assert observation_ids == [3]
    assert streamer._last_processed_id_tmp == 3


def test_load_new_actions_for_periodic_delete_returns_every_row(tmp_path) -> None:
    db_path = tmp_path / "actions.db"
    _create_observations(db_path)
    streamer = Streamer(
        str(db_path),
        str(tmp_path / "screens"),
        periodic_delete=True,
    )

    actions, observation_ids = streamer._load_new_actions_from_db()

    assert [action.content for action in actions] == [
        "first input",
        "screenshot",
        "second input",
    ]
    assert observation_ids == [1, 2, 3]


def test_untimed_actions_are_preserved_without_guessing_capture_time(tmp_path):
    db_path = tmp_path / "actions.db"
    with sqlite3.connect(db_path) as connection:
        connection.execute("CREATE TABLE observations (id, content, content_type)")
        connection.execute("INSERT INTO observations VALUES (1, 'click', 'input_text')")
    streamer = Streamer(str(db_path), str(tmp_path / "screens"))
    assert streamer._load_new_actions_from_db() == ([TimedAction("click", None)], [1])
