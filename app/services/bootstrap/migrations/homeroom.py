def migrate_homeroom(connection, inspector):
    if "classes" not in inspector.get_table_names():
        return
    columns = {column["name"] for column in inspector.get_columns("classes")}
    if "homeroom_teacher_id" not in columns:
        connection.exec_driver_sql(
            "ALTER TABLE classes ADD COLUMN homeroom_teacher_id INTEGER "
            "REFERENCES teachers(id) ON DELETE SET NULL"
        )
    if "homeroom_teacher_name" not in columns:
        connection.exec_driver_sql(
            "ALTER TABLE classes ADD COLUMN homeroom_teacher_name VARCHAR(120) NOT NULL DEFAULT ''"
        )
