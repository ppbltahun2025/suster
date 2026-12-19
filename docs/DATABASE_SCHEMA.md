# Skema Database

Database berupa spreadsheet privat `SUSTER_DB`, satu worksheet per tabel. Tiap sel berisi JSON supaya `001` tidak berubah menjadi 1. Jangan mengedit isinya dengan tangan.

| Tabel | Isi | Relasi |
|---|---|---|
| `users` | Email, nama, peran, status aktif | |
| `sessions` | Hash token sesi dan masa berlaku | `user_id` |
| `projects` | Nama, status, dan seluruh konfigurasi dalam `config` | `created_by` |
| `members` | Peran dan cakupan tugas per kegiatan | `project_id`, `user_id` |
| `object_states` | Status survei, kunci petugas, tag, nomor urut | `project_id` |
| `sequences` | Nomor terakhir per kelompok | `project_id` |
| `folders` | ID folder Drive yang sudah dibuat | |
| `photos` | Lokasi, tag, ID file, status, error | `project_id`, `user_id` |
| `activity` | Log aktivitas | `project_id`, `user_id` |

## Padanan dengan daftar tabel di rencana awal

| Rencana awal | Tempat sekarang |
|---|---|
| `roles`, `user_permissions` | `users.role`, `members.role` |
| `survey_members`, `object_assignments` | `members` |
| `spreadsheet_sources`, `spreadsheet_worksheets`, `sheet_mappings`, `schema_versions` | `projects.config.source` |
| `photo_requirements` | `projects.config.photos` |
| `tag_configurations`, `tag_options`, `survey_field_schemas` | `projects.config.tag` |
| `drive_storage_configurations` | `projects.config.drive` |
| `photo_uploads`, `photo_metadata`, `sync_jobs`, `sync_logs` | `photos` dan `activity` |
| `google_connections` | Tidak ada, karena SUSTER tidak menyimpan token Google |

Isi spreadsheet survei tidak disalin ke database.
