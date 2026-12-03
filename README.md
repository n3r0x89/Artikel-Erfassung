# Artikel-Erfassung

Handy-Web-App: Artikel mit Etikett fotografieren, Teil auf dem Messblatt maßgetreu fotografieren, freigeben – alle Kollegen sehen dieselbe Liste und können sie als Excel herunterladen (Bild links in Originalgröße, Barcode, Artikelnummer, Datum – Hochformat).

**App:** https://n3r0x89.github.io/Artikel-Erfassung/

## Ablauf
1. **Etikett fotografieren** – EAN wird per Barcode-Scanner gelesen, die Artikelnummer per Texterkennung (beides vor dem Freigeben korrigierbar).
2. **Teil auf das Messblatt legen und fotografieren** – alle 4 Ecken-Marker müssen im Bild sein. Die App entzerrt das Foto, findet das Teil, schneidet es zu und entfernt den Hintergrund.
3. **Freigeben** – landet in der gemeinsamen Liste.
4. **Liste & Excel** – Vorschau, Bearbeiten/Löschen, Excel herunterladen oder direkt teilen (Mail, WhatsApp …).

**Ordner:** In „Liste & Excel“ lassen sich Ordner anlegen, umbenennen und löschen. Beim Freigeben und Bearbeiten wählt man den Ordner; Liste und Excel zeigen dann nur diesen Ordner. Wird ein Ordner gelöscht, landen seine Artikel unter „Ohne Ordner“.

**Name:** Beim ersten Start trägt jeder in den Einstellungen seinen Namen ein (Pflicht). Er steht oben im Titel und wird bei jedem Artikel gespeichert – wer ihn erfasst und wer ihn zuletzt geändert hat (Spalten „Erfasst von“ / „Zuletzt geändert“).

**A4-Seiten:** Die Liste zeigt, wie viele A4-Seiten der Ausdruck (100 %, Hochformat) ergibt, wie voll die letzte Seite ist und wo jeweils eine neue Seite beginnt.

Welche Spalten in Liste und Excel stehen (Bild, Barcode, Artikelnummer, EAN, eigenes Feld, Maße, Erfasst am, Erfasst von), wird beim ersten Start abgefragt und ist unter „Einstellungen“ änderbar (je Gerät gespeichert).

Messblatt: `Messblatt A4.pdf` mit 100 % („Tatsächliche Größe“) drucken. Den 100-mm-Kontrollbalken nachmessen; Abweichungen in der App unter „Druck-Korrektur“ eintragen.

## Einrichtung (einmalig)
1. **Supabase**: Im Dashboard → *SQL Editor* den Inhalt von `supabase-setup.sql` ausführen.
2. **Registrierung sperren**: *Authentication → Sign In / Providers* → „Allow new users to sign up“ ausschalten.
3. **Kollegen anlegen**: *Authentication → Users → Add user → Create new user*, E-Mail + Passwort, „Auto Confirm User“ anhaken. Zugangsdaten an die Kollegen geben.
4. **GitHub Pages**: Repo → *Settings → Pages* → Source „Deploy from a branch“, Branch `main`, Ordner `/ (root)`.

Hinweis: Supabase pausiert kostenlose Projekte nach 1 Woche ohne Nutzung (Warn-Mail vorher, im Dashboard mit einem Klick wieder aktivierbar).

## Dateien
- `index.html`, `app.js` – Oberfläche und Ablauf
- `vision.js` – Marker-Erkennung, Entzerrung, Freistellung
- `xlsx.js` – EAN-Strichcode und Excel-Erzeugung (ohne Bibliotheken)
- `config.js` – Supabase-Adresse und öffentlicher Schlüssel
- `supabase-setup.sql` – Datenbank, Foto-Speicher, Zugriffsregeln
- `supabase-update-namen.sql` – nachträglich: Spalten für Namen (wer hat was erfasst/geändert)
- `supabase-update-ordner.sql` – nachträglich: Ordner für bestehende Installationen
- `Messblatt A4.pdf` / `sheet.py` – Messblatt und Generator
