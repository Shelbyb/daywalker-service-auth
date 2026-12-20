-- Removes the unused daily-count table; origin checks are stored per request in origin_check_events.
DROP TABLE "origin_check_daily";
