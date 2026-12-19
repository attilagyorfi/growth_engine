-- 0029: G0 takarítás – a `leads` tábla törlése, a hírlevél-feliratkozók megtartásával.
-- (a) newsletter_subscribers: új tábla a regisztrációkor hírlevélre feliratkozóknak
--     (e-mail címenként egy sor).
-- (b) A meglévő feliratkozók átmásolása a leads táblából (source = 'regisztráció'
--     vagy company = 'Hírlevél feliratkozó'). Az e-mail kisbetűsítve kerül át (az új
--     regisztráció is így ír); az INSERT IGNORE az egyedi e-mail miatt címenként a
--     legkorábbi sort tartja meg.
-- (c) A leads tábla törlése. Az outbound_emails és inbound_emails már a 0016-ban törlődött.
--
-- A migrate-db.mjs minden indulásnál minden fájlt újrafuttat. A 0001 ilyenkor üresen
-- újra létrehozza a leads táblát, ez a fájl pedig (üres másolás után) újra törli,
-- ugyanúgy, ahogy a 0002/0016 párosnál az outbound_emails. Ha a másolás hibával
-- áll meg, a migrate-db.mjs a fájl további utasításait nem futtatja, így a DROP sem fut le.
--
-- VISSZAFORDÍTHATATLAN: a nem-hírlevél leadek (kézzel felvett CRM-sorok) törlődnek.
-- Merge (= élesítés) előtt mentés az adatbázison belül, lásd a PR leírását:
-- CREATE TABLE leads_backup_20261219 LIKE leads; INSERT INTO leads_backup_20261219 SELECT * FROM leads;
CREATE TABLE IF NOT EXISTS `newsletter_subscribers` (
	`id` varchar(64) NOT NULL,
	`email` varchar(320) NOT NULL,
	`name` varchar(255),
	`source` varchar(100) DEFAULT 'regisztráció',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `newsletter_subscribers_id` PRIMARY KEY(`id`),
	CONSTRAINT `newsletter_subscribers_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
INSERT IGNORE INTO `newsletter_subscribers` (`id`, `email`, `name`, `source`, `createdAt`)
SELECT `id`, LOWER(TRIM(`email`)), `contact`, `source`, `createdAt` FROM `leads`
WHERE `source` = 'regisztráció' OR `company` = 'Hírlevél feliratkozó'
ORDER BY `createdAt` ASC;
--> statement-breakpoint
DROP TABLE IF EXISTS `leads`;
