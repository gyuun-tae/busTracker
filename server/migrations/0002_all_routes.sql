-- every route of a region is registered (stops, on-demand live view); only "tracked" ones are polled by the
-- cron every minute (API quota), the others only while someone has them open
ALTER TABLE routes ADD COLUMN tracked INTEGER NOT NULL DEFAULT 1;
