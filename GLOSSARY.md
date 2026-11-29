# Glossary

**Kodbas**: Ett TypeScript/JavaScript-projekt som användaren vill förstå. Inte samma sak som en databas.

**Galax**: Hela den visuella bilden av en kodbas.

**Grannegalax**: Ett externt paket (t.ex. `react`, `next`) som kodbasen importerar från. Syns som en egen, blekare galax i utkanten. Inuti visas bara det kodbasen faktiskt använder, inte paketets egna filer.
_Undvik_: extern stjärna, beroende-nod

**Dold**: Något som finns i kodbasen men medvetet inte visas i galaxen, t.ex. Nodes inbyggda moduler, genererade mappar eller sådant användaren valt att ignorera.

**Stjärna**: En fil (modul) i kodbasen. Den minsta enheten som syns i galaxen när man ser helheten.
_Undvik_: nod, punkt

**Koppling**: Att en stjärna importerar något från en annan stjärna. Ritas som ett streck mellan dem, med en etikett som visar vad som importeras och vilka typer det har.
_Undvik_: kant, länk

**Dataflöde**: Vilken data som går över en koppling, utläst från typerna i koden. Inte samma sak som körordning.

**Körordning**: I vilken ordning saker händer medan appen kör. Ingår inte i första versionen.

**Startpunkt**: En stjärna som ramverket eller körmiljön anropar utifrån, t.ex. en Next.js-sida eller en API-route. Ingen annan stjärna har kopplingar in till den; det är där flödet börjar. Ser annorlunda ut än vanliga stjärnor.
_Undvik_: entrypoint, rot

**Teststjärna**: En stjärna som är en testfil. Syns som standard men ser annorlunda ut än appens egna stjärnor.

**Planet**: Något som finns inuti en stjärna: en funktion, komponent eller typ som filen definierar. Syns när man klickar på stjärnan.
