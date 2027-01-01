(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FOOTMOTRosterDepth = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 2;
  const TARGET_SIZE = Object.freeze({
    'Devilguy FC':22,'Baron Zurich':22,'WSG':22,'Mansight City':22,'Loverpool':22,
    'Sanpoli':22,'Tottem - Praham':20,'Baron Zaventer':20,'Varcerona FC':22,
    'A.T Marcia FC':22,'Milos Drusken':18,'Brock & Saga':22,'Alton Limbo':18,
    'Sendo Sadam':18,'Turino':22,'Red Mortar':22,'Warriter':18,
    'Ahove & Sabaori':22,'Bournmeth':22,'Irlo Mikza':22,'Asva Mikza':22,
    'Verona Calcio':18,'Verdonia':18,'Re_Al Madrino':22,'Sevilla Azul':22,
    'Hoffenheim':18,'Westford Athletic':18,'Blueburns':22,'Lyon Etoile':20,
    'Marseille Port':20,'Monaco Riviera':20,'Lazio':20,'AS Roma':20,
    'Atalanta':20,'RB Leipzig':20,'Eintracht Frankfurt':20,'Rhinewald FC':18
  });
  const TARGET_POWER = Object.freeze({
    'Devilguy FC':86.0,'Baron Zurich':86.0,'WSG':85.6,'Mansight City':85.4,
    'Loverpool':84.8,'Sanpoli':82.5,'Tottem - Praham':82.2,'Baron Zaventer':82.5,
    'Varcerona FC':86.2,'A.T Marcia FC':83.5,'Milos Drusken':77.0,
    'Brock & Saga':82.0,'Alton Limbo':74.5,'Sendo Sadam':74.5,'Turino':85.5,
    'Red Mortar':86.0,'Warriter':75.0,'Ahove & Sabaori':79.0,'Bournmeth':77.0,
    'Irlo Mikza':84.5,'Asva Mikza':85.5,'Verona Calcio':75.5,'Verdonia':75.5,
    'Re_Al Madrino':86.5,'Sevilla Azul':78.5,'Hoffenheim':76.0,
    'Westford Athletic':75.0,'Blueburns':86.0,'Lyon Etoile':78.0,
    'Marseille Port':77.5,'Monaco Riviera':79.0,'Lazio':79.5,'AS Roma':80.0,
    'Atalanta':79.8,'RB Leipzig':80.0,'Eintracht Frankfurt':79.0,'Rhinewald FC':75.0
  });
  const IDENTITY = Object.freeze({
    'Blueburns':{team:'Chelsea',era:'2005/06 Mourinho',kind:'historical',source:'Chelsea 2005/06 archive'},
    'Red Mortar':{team:'Arsenal',era:'2003/04 Invincibles',kind:'historical',source:'Premier League 2003/04 squad archive'},
    'Devilguy FC':{team:'Manchester United',era:'1998/99 Treble',kind:'historical',source:'Manchester United 1998/99 appearance archive'},
    'Asva Mikza':{team:'AC Milan',era:'late 1990s-2000s',kind:'historical',source:'AC Milan official 2002/03 and 2006/07 roster archives'},
    'Turino':{team:'Juventus',era:'2015-2017',kind:'historical',source:'Juventus official 2016/17 first-team roster'},
    'Hoffenheim':{team:'TSG Hoffenheim',era:'2026/27',kind:'modern',source:'FotMob 2026/27 squad'},
    'Re_Al Madrino':{team:'Real Madrid',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Varcerona FC':{team:'Barcelona',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'WSG':{team:'Paris Saint-Germain',era:'2026/27',kind:'modern',source:'FotMob 2026/27 / PSG official squad'},
    'Baron Zurich':{team:'Bayern Munich',era:'2026/27',kind:'modern',source:'FotMob 2026/27 / DFB data center'},
    'Baron Zaventer':{team:'Bayer Leverkusen',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Tottem - Praham':{team:'Tottenham Hotspur',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Loverpool':{team:'Liverpool',era:'2026/27',kind:'modern',source:'FotMob 2026/27 / Premier League squad'},
    'Mansight City':{team:'Manchester City',era:'2026/27',kind:'modern',source:'FotMob 2026/27 / Premier League squad'},
    'Ahove & Sabaori':{team:'Brighton & Hove Albion',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Bournmeth':{team:'AFC Bournemouth',era:'2026/27',kind:'modern',source:'FotMob 2026/27 / Premier League squad'},
    'A.T Marcia FC':{team:'Atlético de Madrid',era:'2026/27',kind:'modern',source:'Atlético official 2026/27 first-team squad'},
    'Brock & Saga':{team:'Borussia Dortmund',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Sevilla Azul':{team:'Sevilla FC',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Sanpoli':{team:'Napoli',era:'2026/27',kind:'modern',source:'FotMob 2026/27 / Napoli official squad'},
    'Lazio':{team:'Lazio',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Irlo Mikza':{team:'Inter Milan',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'AS Roma':{team:'AS Roma',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Atalanta':{team:'Atalanta',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'RB Leipzig':{team:'RB Leipzig',era:'2026/27',kind:'modern',source:'FotMob 2026/27'},
    'Eintracht Frankfurt':{team:'Eintracht Frankfurt',era:'2026/27',kind:'modern',source:'FotMob 2026/27'}
  });
  const ROWS = "Blueburns|Carlo Cudicini|GK|Italy|🇮🇹|81|32||Cudicini\nBlueburns|Wayne Bridge|LB|England|🏴|81|25||Bridge\nBlueburns|Glen Johnson|RB|England|🏴|80|21||Johnson\nBlueburns|William Gallas|CB/LB|France|🇫🇷|86|28||Gallas\nBlueburns|Robert Huth|CB|Germany|🇩🇪|79|21||Huth\nBlueburns|Geremi|RB/RM|Cameroon|🇨🇲|79|27||Geremi\nBlueburns|Shaun Wright-Phillips|RW|England|🏴|82|24||Wright Phillips\nBlueburns|Joe Cole|CAM/RW|England|🏴|85|24||Joe Cole\nBlueburns|Eidur Gudjohnsen|ST/CAM|Iceland|🇮🇸|84|27||Gudjohnsen\nBlueburns|Hernán Crespo|ST|Argentina|🇦🇷|85|30||Crespo\nBlueburns|Lassana Diarra|CDM/CM|France|🇫🇷|78|20||Diarra\nRed Mortar|Martin Keown|CB|England|🏴|81|37||Keown\nRed Mortar|Ray Parlour|CM/RM|England|🏴|82|31||Parlour\nRed Mortar|Edu|CM/CDM|Brazil|🇧🇷|82|25||Edu\nRed Mortar|José Antonio Reyes|LW/ST|Spain|🇪🇸|84|20||Reyes\nRed Mortar|Sylvain Wiltord|ST/RW|France|🇫🇷|82|29||Wiltord\nRed Mortar|Nwankwo Kanu|ST/CAM|Nigeria|🇳🇬|81|27||Kanu\nRed Mortar|Gaël Clichy|LB|France|🇫🇷|79|18||Clichy\nRed Mortar|Pascal Cygan|CB|France|🇫🇷|77|30||Cygan\nRed Mortar|Jérémie Aliadière|ST|France|🇫🇷|74|20||Aliadiere\nDevilguy FC|Nicky Butt|CDM/CM|England|🏴|83|24||Butt\nDevilguy FC|Phil Neville|RB/CM|England|🏴|80|22||Phil Neville\nDevilguy FC|Jesper Blomqvist|LM/LW|Sweden|🇸🇪|78|25||Blomqvist\nDevilguy FC|Teddy Sheringham|ST|England|🏴|84|33||Sheringham\nDevilguy FC|Ole Gunnar Solskjær|ST|Norway|🇳🇴|86|26||Solskjaer\nDevilguy FC|Wes Brown|CB/RB|England|🏴|79|19||Wes Brown\nDevilguy FC|Henning Berg|CB|Norway|🇳🇴|80|29||Henning Berg\nDevilguy FC|David May|CB|England|🏴|76|29||David May\nDevilguy FC|Raimond van der Gouw|GK|Netherlands|🇳🇱|77|36||Van der Gouw\nAsva Mikza|Massimo Ambrosini|CM/CDM|Italy|🇮🇹|83|26||Ambrosini\nAsva Mikza|Alessandro Costacurta|CB|Italy|🇮🇹|82|36||Costacurta\nAsva Mikza|Serginho|LB/LM|Brazil|🇧🇷|83|31||Serginho\nAsva Mikza|Kakha Kaladze|CB/LB|Georgia|🇬🇪|83|25||Kaladze\nAsva Mikza|Jon Dahl Tomasson|ST|Denmark|🇩🇰|80|26||Tomasson\nAsva Mikza|Rui Costa|CAM/CM|Portugal|🇵🇹|84|30||Rui Costa\nAsva Mikza|Alberto Gilardino|ST|Italy|🇮🇹|82|24||Gilardino\nAsva Mikza|Marek Jankulovski|LB/LM|Czech Republic|🇨🇿|83|29||Jankulovski\nAsva Mikza|Daniele Bonera|CB/RB|Italy|🇮🇹|78|25||Bonera\nAsva Mikza|Massimo Oddo|RB|Italy|🇮🇹|81|30||Oddo\nTurino|Claudio Marchisio|CM/CDM|Italy|🇮🇹|86|30||Marchisio\nTurino|Alex Sandro|LB/LWB|Brazil|🇧🇷|86|25||Alex Sandro\nTurino|Stephan Lichtsteiner|RB/RWB|Switzerland|🇨🇭|83|32||Lichtsteiner\nTurino|Daniele Rugani|CB|Italy|🇮🇹|80|22||Rugani\nTurino|Medhi Benatia|CB|Morocco|🇲🇦|83|29||Benatia\nTurino|Neto|GK|Brazil|🇧🇷|81|27||Neto\nTurino|Mario Lemina|CM/CDM|Gabon|🇬🇦|79|23||Lemina\nTurino|Marko Pjaca|LW/RW|Croatia|🇭🇷|80|21||Pjaca\nTurino|Patrice Evra|LB|France|🇫🇷|81|35||Evra\nTurino|Hernanes|CM/CAM|Brazil|🇧🇷|79|31||Hernanes\nTurino|Kwadwo Asamoah|LB/CM|Ghana|🇬🇭|81|27||Asamoah\nRe_Al Madrino|Andriy Lunin|GK|Ukraine|🇺🇦|82|27||Lunin\nRe_Al Madrino|Trent Alexander-Arnold|RB/CM|England|🏴|87|28||Alexander Arnold\nRe_Al Madrino|Éder Militão|CB|Brazil|🇧🇷|86|28||Militao\nRe_Al Madrino|Antonio Rüdiger|CB|Germany|🇩🇪|85|33||Rudiger\nRe_Al Madrino|Ferland Mendy|LB|France|🇫🇷|82|31||Mendy\nRe_Al Madrino|Eduardo Camavinga|CM/CDM|France|🇫🇷|86|24||Camavinga\nRe_Al Madrino|Arda Güler|CAM/RW|Türkiye|🇹🇷|85|21||Guler\nRe_Al Madrino|Dani Ceballos|CM|Spain|🇪🇸|80|30||Ceballos\nVarcerona FC|Marc-André ter Stegen|GK|Germany|🇩🇪|85|34||Ter Stegen\nVarcerona FC|Wojciech Szczęsny|GK|Poland|🇵🇱|82|36||Szczesny\nVarcerona FC|Alejandro Balde|LB/LWB|Spain|🇪🇸|83|23||Balde\nVarcerona FC|Eric García|CB/DM|Spain|🇪🇸|81|25||Eric Garcia\nVarcerona FC|Andreas Christensen|CB|Denmark|🇩🇰|82|30||Christensen\nVarcerona FC|Frenkie de Jong|CM/CDM|Netherlands|🇳🇱|87|29||Frenkie de Jong\nVarcerona FC|Gavi|CM/CAM|Spain|🇪🇸|85|22||Gavi\nVarcerona FC|Fermín López|CAM/CM|Spain|🇪🇸|82|23||Fermin Lopez\nVarcerona FC|Dani Olmo|CAM/LW|Spain|🇪🇸|86|28||Dani Olmo\nVarcerona FC|Ferran Torres|LW/ST|Spain|🇪🇸|83|26||Ferran Torres\nVarcerona FC|Robert Lewandowski|ST|Poland|🇵🇱|85|38||Lewandowski\nWSG|Lucas Beraldo|CB/LB|Brazil|🇧🇷|82|23||Beraldo\nWSG|Illia Zabarnyi|CB|Ukraine|🇺🇦|83|24||Zabarnyi\nWSG|Lucas Hernández|CB/LB|France|🇫🇷|82|30||Lucas Hernandez\nWSG|Fabián Ruiz|CM|Spain|🇪🇸|84|30||Fabian Ruiz\nWSG|Senny Mayulu|CM/CAM|France|🇫🇷|79|20||Mayulu\nWSG|Maghnes Akliouche|CAM/RW|France|🇫🇷|84|24||Akliouche\nWSG|Lucas Chevalier|GK|France|🇫🇷|85|25||Chevalier\nWSG|Matvey Safonov|GK|Russia|🇷🇺|82|27||Safonov\nWSG|Quentin Ndjantou|ST/LW|France|🇫🇷|75|19||Ndjantou\nBaron Zurich|Sven Ulreich|GK|Germany|🇩🇪|77|38||Ulreich\nBaron Zurich|Jonas Urbig|GK|Germany|🇩🇪|80|23||Urbig\nBaron Zurich|Sacha Boey|RB|France|🇫🇷|80|26||Boey\nBaron Zurich|Konrad Laimer|RB/CM|Austria|🇦🇹|85|29||Laimer\nBaron Zurich|Min-jae Kim|CB|South Korea|🇰🇷|84|30||Kim Min-jae\nBaron Zurich|Hiroki Itō|CB/LB|Japan|🇯🇵|81|27||Hiroki Ito\nBaron Zurich|Tom Bischof|CM/CAM|Germany|🇩🇪|80|21||Bischof\nBaron Zurich|Serge Gnabry|LW/RW|Germany|🇩🇪|84|31||Gnabry\nBaron Zurich|Lennart Karl|RW/CAM|Germany|🇩🇪|79|18||Lennart Karl\nBaron Zaventer|Mark Flekken|GK|Netherlands|🇳🇱|83|33||Flekken\nBaron Zaventer|Janis Blaswich|GK|Germany|🇩🇪|77|35||Blaswich\nBaron Zaventer|Guéla Doué|RB/CB|Ivory Coast|🇨🇮|80|24||Guéla Doue\nBaron Zaventer|Facundo Medina|CB/LB|Argentina|🇦🇷|82|27||Medina\nBaron Zaventer|Jarell Quansah|CB/RB|England|🏴|82|23||Quansah\nBaron Zaventer|Loïc Badé|CB|France|🇫🇷|82|26||Bade\nBaron Zaventer|Edmond Tapsoba|CB|Burkina Faso|🇧🇫|84|27||Tapsoba\nBaron Zaventer|Tim Oermann|CB|Germany|🇩🇪|77|23||Oermann\nBaron Zaventer|Miguel Gutiérrez|LB/LWB|Spain|🇪🇸|83|25||Miguel Gutierrez\nBaron Zaventer|Aleix García|CDM/CM|Spain|🇪🇸|82|29||Aleix Garcia\nBaron Zaventer|Jonas Hofmann|CAM/RW|Germany|🇩🇪|79|34||Hofmann\nBaron Zaventer|Malik Tillman|CAM/LW|United States|🇺🇸|84|24||Tillman\nTottem - Praham|Antonín Kinský|GK|Czech Republic|🇨🇿|80|23||Kinsky\nTottem - Praham|Martin Dúbravka|GK|Slovakia|🇸🇰|77|37||Dubravka\nTottem - Praham|Brandon Austin|GK|England|🏴|72|27||Brandon Austin\nTottem - Praham|Archie Gray|RB/CM|England|🏴|81|20||Archie Gray\nTottem - Praham|Tosin Adarabioyo|CB|England|🏴|80|29||Tosin\nTottem - Praham|Marcos Senesi|CB|Argentina|🇦🇷|82|29||Senesi\nTottem - Praham|Jan Paul van Hecke|CB|Netherlands|🇳🇱|81|26||Van Hecke\nTottem - Praham|Ben Davies|CB/LB|Wales|🏴|79|33||Ben Davies\nTottem - Praham|Micky van de Ven|CB/LB|Netherlands|🇳🇱|86|25||Micky Van de Ven\nTottem - Praham|Richarlison|ST|Brazil|🇧🇷|82|29||Richarlison\nLoverpool|Giorgi Mamardashvili|GK|Georgia|🇬🇪|84|25||Mamardashvili\nLoverpool|Freddie Woodman|GK|England|🏴|74|29||Woodman\nLoverpool|Joe Gomez|CB/RB|England|🏴|82|29||Joe Gomez\nLoverpool|Milos Kerkez|LB/LWB|Hungary|🇭🇺|83|22||Kerkez\nLoverpool|Conor Bradley|RB|Northern Ireland|🇬🇧|82|23||Bradley\nLoverpool|Giovanni Leoni|CB|Italy|🇮🇹|78|20||Leoni\nLoverpool|Kostas Tsimikas|LB|Greece|🇬🇷|79|30||Tsimikas\nLoverpool|Wataru Endō|CDM/CM|Japan|🇯🇵|80|33||Wataru Endo\nLoverpool|Florian Wirtz|CAM/CM|Germany|🇩🇪|89|23||Wirtz\nLoverpool|Ryan Gravenberch|CM/CDM|Netherlands|🇳🇱|86|24||Gravenberch\nLoverpool|Alexander Isak|ST|Sweden|🇸🇪|88|27||Isak\nLoverpool|Cody Gakpo|LW/ST|Netherlands|🇳🇱|85|27||Gakpo\nMansight City|Gianluigi Donnarumma|GK|Italy|🇮🇹|88|27||Donnarumma\nMansight City|Marcus Bettinelli|GK|England|🏴|72|34||Bettinelli\nMansight City|Marc Guéhi|CB|England|🏴|85|25||Guehi\nMansight City|Rayan Aït-Nouri|LB/LWB|Algeria|🇩🇿|83|25||Ait Nouri\nMansight City|Vitor Reis|CB|Brazil|🇧🇷|78|20||Vitor Reis\nMansight City|Joško Gvardiol|CB/LB|Croatia|🇭🇷|87|24||Gvardiol\nMansight City|Mateo Kovačić|CM|Croatia|🇭🇷|82|32||Kovacic\nMansight City|Rayan Cherki|CAM/RW|France|🇫🇷|86|23||Cherki\nMansight City|Jérémy Doku|LW/RW|Belgium|🇧🇪|84|24||Doku\nMansight City|Antoine Semenyo|RW/ST|Ghana|🇬🇭|85|26||Semenyo\nMansight City|Matheus Nunes|CM/RB|Portugal|🇵🇹|83|28||Matheus Nunes\nAhove & Sabaori|Bart Verbruggen|GK|Netherlands|🇳🇱|85|24||Verbruggen\nAhove & Sabaori|Jason Steele|GK|England|🏴|73|36||Steele\nAhove & Sabaori|Tom McGill|GK|Canada|🇨🇦|70|26||McGill\nAhove & Sabaori|Jaouen Hadjam|LB/LWB|Algeria|🇩🇿|77|23||Hadjam\nAhove & Sabaori|Pascal Struijk|CB/LB|Netherlands|🇳🇱|82|27||Struijk\nAhove & Sabaori|Lewis Dunk|CB|England|🏴|81|35||Dunk\nAhove & Sabaori|Costinha|RB/RWB|Portugal|🇵🇹|79|26||Costinha\nAhove & Sabaori|Olivier Boscagli|CB/LB|France|🇫🇷|80|29||Boscagli\nAhove & Sabaori|Ferdi Kadıoğlu|LB/RB|Türkiye|🇹🇷|82|27||Ferdi Kadioglu\nAhove & Sabaori|Maxim De Cuyper|LB/LWB|Belgium|🇧🇪|79|25||De Cuyper\nAhove & Sabaori|Michael Svoboda|CB|Austria|🇦🇹|76|28||Svoboda\nAhove & Sabaori|Luka Vušković|CB|Croatia|🇭🇷|83|19||Vuskovic\nAhove & Sabaori|Jack Hinshelwood|CM/RB|England|🏴|79|21||Hinshelwood\nAhove & Sabaori|Pascal Groß|CM|Germany|🇩🇪|81|35||Pascal Gross\nAhove & Sabaori|Yasin Ayari|CM/CAM|Sweden|🇸🇪|79|23||Ayari\nAhove & Sabaori|Mats Wieffer|CDM/CM|Netherlands|🇳🇱|82|27||Wieffer\nAhove & Sabaori|Kaoru Mitoma|LW/LM|Japan|🇯🇵|86|29||Mitoma\nAhove & Sabaori|Georginio Rutter|CAM/ST|France|🇫🇷|82|24||Rutter\nAhove & Sabaori|Yankuba Minteh|RW|Gambia|🇬🇲|82|22||Minteh\nAhove & Sabaori|Stefanos Tzimas|ST|Greece|🇬🇷|79|20||Tzimas\nAhove & Sabaori|Charalampos Kostoulas|ST|Greece|🇬🇷|78|19||Kostoulas\nBournmeth|Djordje Petrović|GK|Serbia|🇷🇸|82|26||Petrovic\nBournmeth|Fraser Forster|GK|England|🏴|75|38||Forster\nBournmeth|Michele Di Gregorio|GK|Italy|🇮🇹|84|29||Di Gregorio\nBournmeth|Julián Araujo|RB|Mexico|🇲🇽|78|24||Julian Araujo\nBournmeth|Adrien Truffert|LB/LWB|France|🇫🇷|80|24||Truffert\nBournmeth|James Hill|CB|England|🏴|75|24||James Hill\nBournmeth|Julio Soler|LB|Argentina|🇦🇷|77|21||Julio Soler\nBournmeth|António Silva|CB|Portugal|🇵🇹|85|22||Antonio Silva\nBournmeth|Adam Smith|RB|England|🏴|74|35||Adam Smith\nBournmeth|Bafodé Diakité|CB/RB|France|🇫🇷|81|25||Diakite\nBournmeth|Max Aarons|RB|England|🏴|77|26||Aarons\nBournmeth|Veljko Milosavljević|CB|Serbia|🇷🇸|76|19||Milosavljevic\nBournmeth|Lewis Cook|CM/CDM|England|🏴|78|29||Lewis Cook\nBournmeth|Alex Scott|CM/CAM|England|🏴|83|23||Alex Scott\nBournmeth|Ryan Christie|CM/LM|Scotland|🏴|78|31||Ryan Christie\nBournmeth|Tyler Adams|CDM/CM|United States|🇺🇸|83|27||Tyler Adams\nBournmeth|Marcus Tavernier|CAM/LW|England|🏴|81|27||Tavernier\nBournmeth|Evanilson|ST|Brazil|🇧🇷|83|26||Evanilson\nBournmeth|Ben Gannon-Doak|RW/ST|Scotland|🏴|78|21||Gannon Doak\nBournmeth|Justin Kluivert|CAM/ST|Netherlands|🇳🇱|82|27||Kluivert\nBournmeth|Amine Adli|LW/RW|Morocco|🇲🇦|81|25||Amine Adli\nBournmeth|Junior Kroupi|ST/CAM|France|🇫🇷|80|19||Kroupi\nBournmeth|Rayan|RW/ST|Brazil|🇧🇷|80|20||Rayan\nA.T Marcia FC|Jan Oblak|GK|Slovenia|🇸🇮|89|33||Oblak\nA.T Marcia FC|José María Giménez|CB|Uruguay|🇺🇾|84|31||Jose Gimenez\nA.T Marcia FC|Robin Le Normand|CB|Spain|🇪🇸|83|30||Le Normand\nA.T Marcia FC|David Hancko|CB/LB|Slovakia|🇸🇰|85|28||Hancko\nA.T Marcia FC|Marc Pubill|RB|Spain|🇪🇸|81|22||Marc Pubill\nA.T Marcia FC|Alejandro Grimaldo|LB/LWB|Spain|🇪🇸|87|31||Grimaldo\nA.T Marcia FC|Koke|CM/CDM|Spain|🇪🇸|81|34||Koke\nA.T Marcia FC|Pablo Barrios|CM|Spain|🇪🇸|85|23||Barrios\nA.T Marcia FC|Marcos Llorente|CM/RM/RB|Spain|🇪🇸|86|31||Llorente\nA.T Marcia FC|Giuliano Simeone|RW/ST|Argentina|🇦🇷|82|23||Giuliano\nA.T Marcia FC|Alexander Sørloth|ST|Norway|🇳🇴|85|31||Sorloth\nA.T Marcia FC|Juan Musso|GK|Argentina|🇦🇷|82|32||Juan Musso\nA.T Marcia FC|Obed Vargas|CM|United States|🇺🇸|77|20||Obed Vargas\nA.T Marcia FC|Johnny Cardoso|CDM/CM|United States|🇺🇸|81|25||Johnny Cardoso\nA.T Marcia FC|Mateus Mendoza|CM|Argentina|🇦🇷|76|21||Mendoza\nA.T Marcia FC|Hjulmand|CDM|Denmark|🇩🇰|83|27||Hjulmand\nA.T Marcia FC|Ademola Lookman|LW/ST|Nigeria|🇳🇬|85|29||Lookman,Ademola Lookmano\nA.T Marcia FC|Jonathan David|ST|Canada|🇨🇦|84|26||Jonathan David\nA.T Marcia FC|Julián Álvarez|ST/CF|Argentina|🇦🇷|89|26||Julian Alvarez\nBrock & Saga|Gregor Kobel|GK|Switzerland|🇨🇭|87|29||Kobel\nBrock & Saga|Patrick Drewes|GK|Germany|🇩🇪|74|33||Drewes\nBrock & Saga|Waldemar Anton|CB|Germany|🇩🇪|83|30||Anton\nBrock & Saga|Nico Schlotterbeck|CB|Germany|🇩🇪|87|27||Schlotterbeck\nBrock & Saga|Ramy Bensebaini|LB/CB|Algeria|🇩🇿|81|31||Bensebaini\nBrock & Saga|Joane Gadou|CB/RB|France|🇫🇷|78|19||Gadou\nBrock & Saga|Emre Can|CDM/CB|Germany|🇩🇪|83|32||Emre Can\nBrock & Saga|Julian Ryerson|RB/LB|Norway|🇳🇴|83|29||Ryerson\nBrock & Saga|Julian Brandt|CAM/CM|Germany|🇩🇪|85|30||Brandt\nBrock & Saga|Marcel Sabitzer|CM/CAM|Austria|🇦🇹|82|32||Sabitzer\nBrock & Saga|Felix Nmecha|CM|Germany|🇩🇪|82|26||Nmecha\nBrock & Saga|Karim Adeyemi|LW/ST|Germany|🇩🇪|84|24||Adeyemi\nBrock & Saga|Serhou Guirassy|ST|Guinea|🇬🇳|86|30||Guirassy\nBrock & Saga|Jobe Bellingham|CM/CAM|England|🏴|82|20||Jobe Bellingham\nBrock & Saga|Maximilian Beier|ST/RW|Germany|🇩🇪|82|24||Beier\nBrock & Saga|Fabio Silva|ST|Portugal|🇵🇹|78|24||Fabio Silva\nBrock & Saga|Kjell Wätjen|CM/CAM|Germany|🇩🇪|76|20||Kjell Watjen\nSevilla Azul|Odysseas Vlachodimos|GK|Greece|🇬🇷|82|32||Vlachodimos\nSevilla Azul|Fran González|GK|Spain|🇪🇸|74|21||Fran Gonzalez\nSevilla Azul|Juan Iglesias|RB|Spain|🇪🇸|78|28||Juan Iglesias\nSevilla Azul|Julio Díaz|LB|Spain|🇪🇸|76|21||Julio Diaz\nSevilla Azul|Kike Salas|CB|Spain|🇪🇸|80|24||Kike Salas\nSevilla Azul|Andrés López|CB|Spain|🇪🇸|75|23||Andres Lopez\nSevilla Azul|Arouna Sangante|CB|Senegal|🇸🇳|79|24||Sangante\nSevilla Azul|Fábio Cardoso|CB|Portugal|🇵🇹|77|32||Fabio Cardoso\nSevilla Azul|Gabriel Suazo|LB|Chile|🇨🇱|80|29||Suazo\nSevilla Azul|José Ángel Carmona|RB/RWB|Spain|🇪🇸|81|24||Carmona\nSevilla Azul|Marcão|CB|Brazil|🇧🇷|76|30||Marcao\nSevilla Azul|Lucien Agoumé|CDM/CM|France|🇫🇷|80|24||Agoume\nSevilla Azul|Alfon González|LW/RW|Spain|🇪🇸|78|27||Alfon Gonzalez\nSevilla Azul|Giorgi Kochorashvili|CM|Georgia|🇬🇪|79|27||Kochorashvili\nSevilla Azul|Peque Fernández|CAM/CM|Spain|🇪🇸|78|24||Peque\nSevilla Azul|Manu Bueno|CM/CDM|Spain|🇪🇸|76|22||Manu Bueno\nSevilla Azul|Jon Guridi|CM|Spain|🇪🇸|76|31||Jon Guridi\nSevilla Azul|Chidera Ejuke|LW/RW|Nigeria|🇳🇬|80|28||Ejuke\nSevilla Azul|Youssouf Fofana|CM/CDM|France|🇫🇷|85|27||Fofana\nSevilla Azul|Rubén Vargas|LW/RW|Switzerland|🇨🇭|82|28||Ruben Vargas\nSevilla Azul|Isaac Romero|ST|Spain|🇪🇸|80|26||Isaac Romero\nSevilla Azul|Lucas Stassin|ST|Belgium|🇧🇪|81|22||Stassin\nSevilla Azul|Félix Correia|RW/LW|Portugal|🇵🇹|78|25||Felix Correia\nSanpoli|Alex Meret|GK|Italy|🇮🇹|84|29||Meret\nSanpoli|Nikita Contini|GK|Italy|🇮🇹|76|30||Contini\nSanpoli|Vanja Milinković-Savić|GK|Serbia|🇷🇸|82|29||Vanja\nSanpoli|Giovanni Di Lorenzo|RB/CB|Italy|🇮🇹|84|33||Di Lorenzo\nSanpoli|Alessandro Buongiorno|CB|Italy|🇮🇹|85|27||Buongiorno\nSanpoli|Benoît Badiashile|CB|France|🇫🇷|82|25||Badiashile\nSanpoli|Amir Rrahmani|CB|Kosovo|🇽🇰|83|32||Rrahmani\nSanpoli|Rafa Marín|CB|Spain|🇪🇸|78|24||Rafa Marin\nSanpoli|Mathías Olivera|LB/LWB|Uruguay|🇺🇾|81|29||Olivera\nSanpoli|Sam Beukema|CB|Netherlands|🇳🇱|82|28||Beukema\nSanpoli|Leonardo Spinazzola|LB/LWB|Italy|🇮🇹|80|33||Spinazzola\nSanpoli|Stanislav Lobotka|CDM/CM|Slovakia|🇸🇰|86|32||Lobotka\nSanpoli|Billy Gilmour|CM/CDM|Scotland|🏴|80|25||Gilmour\nSanpoli|Scott McTominay|CM/CDM|Scotland|🏴|85|30||McTominay\nSanpoli|Kevin De Bruyne|CAM/CM|Belgium|🇧🇪|88|35||De Bruyne\nSanpoli|Frank Anguissa|CM/CDM|Cameroon|🇨🇲|83|31||Anguissa\nSanpoli|David Neres|RW/LW|Brazil|🇧🇷|84|29||Neres\nSanpoli|Matteo Politano|RW|Italy|🇮🇹|82|33||Politano\nSanpoli|Rasmus Højlund|ST|Denmark|🇩🇰|84|23||Hojlund\nLazio|Christos Mandas|GK|Greece|🇬🇷|82|25||Mandas,Christo Mandaro\nLazio|Edoardo Motta|GK|Italy|🇮🇹|73|21||Edoardo Motta\nLazio|Nuno Tavares|LB/LWB|Portugal|🇵🇹|82|26||Nuno Tavares\nLazio|Danilho Doekhi|CB|Netherlands|🇳🇱|81|28||Doekhi,Danilo Doekho\nLazio|Alfonso Pedraza|LB/LWB|Spain|🇪🇸|80|30||Pedraza\nLazio|Oliver Provstgaard|CB|Denmark|🇩🇰|78|23||Provstgaard,Oliver Provost\nLazio|Fisayo Dele-Bashiru|CM/CAM|Nigeria|🇳🇬|79|25||Dele Bashiru\nLazio|Davide Frattesi|CM|Italy|🇮🇹|84|26||Frattesi\nLazio|Kenneth Taylor|CM/CDM|Netherlands|🇳🇱|83|24||Kenneth Taylor,Kenneth Tayloro\nLazio|Danilo Cataldi|CDM/CM|Italy|🇮🇹|80|32||Cataldi\nAS Roma|Devis Vásquez|GK|Colombia|🇨🇴|76|28||Devis Vasquez\nAS Roma|Pierluigi Gollini|GK|Italy|🇮🇹|77|31||Gollini\nAS Roma|Konstantinos Koulierakis|CB|Greece|🇬🇷|83|23||Koulierakis\nAS Roma|Nahuel Molina|RB/RWB|Argentina|🇦🇷|84|28||Nahuel Molina\nAS Roma|Mario Hermoso|CB/LB|Spain|🇪🇸|81|31||Hermoso\nAS Roma|Leonardo Balerdi|CB|Argentina|🇦🇷|83|27||Balerdi\nAS Roma|Devyne Rensch|RB/LB|Netherlands|🇳🇱|79|23||Rensch\nAS Roma|Bryan Cristante|CM/CDM|Italy|🇮🇹|81|31||Cristante\nAS Roma|Lorenzo Pellegrini|CAM/CM|Italy|🇮🇹|83|30||Pellegrini\nAS Roma|Wesley|RB/LB|Brazil|🇧🇷|81|22||Wesley\nAS Roma|Rodrigo Mora|CAM|Portugal|🇵🇹|78|19||Rodrigo Mora\nIrlo Mikza|Josep Martínez|GK|Spain|🇪🇸|82|28||Josep Martinez\nIrlo Mikza|Raffaele Di Gennaro|GK|Italy|🇮🇹|73|33||Di Gennaro\nIrlo Mikza|John Stones|CB|England|🏴|83|32||John Stones\nIrlo Mikza|Manuel Akanji|CB/RB|Switzerland|🇨🇭|82|31||Akanji\nIrlo Mikza|Benjamin Pavard|CB/RB|France|🇫🇷|83|30||Pavard\nIrlo Mikza|Carlos Augusto|LB/CB|Brazil|🇧🇷|82|27||Carlos Augusto\nIrlo Mikza|Yann Bisseck|CB|Germany|🇩🇪|82|26||Bisseck\nIrlo Mikza|Alessandro Bastoni|CB/LB|Italy|🇮🇹|88|27||Bastoni\nIrlo Mikza|Piotr Zieliński|CM/CAM|Poland|🇵🇱|84|32||Zielinski\nIrlo Mikza|Petar Sučić|CM/CDM|Croatia|🇭🇷|82|23||Sucic\nIrlo Mikza|Federico Dimarco|LB/LWB|Italy|🇮🇹|87|29||Dimarco\nIrlo Mikza|Marcus Thuram|ST|France|🇫🇷|87|29||Marcus Thuram\nIrlo Mikza|Ange-Yoan Bonny|ST|Ivory Coast|🇨🇮|80|23||Bonny\nRB Leipzig|Ørjan Nyland|GK|Norway|🇳🇴|77|35||Nyland\nRB Leipzig|Maarten Vandevoordt|GK|Belgium|🇧🇪|81|24||Vandevoordt\nRB Leipzig|Ridle Baku|RB/RWB|Germany|🇩🇪|82|28||Ridle Baku\nRB Leipzig|Benjamin Henrichs|RB/LB|Germany|🇩🇪|82|29||Henrichs\nRB Leipzig|Max Finkgräfe|LB|Germany|🇩🇪|77|22||Finkgrafe\nRB Leipzig|Ezechiel Banzuzi|CM|Congo DR|🇨🇩|79|21||Banzuzi\nRB Leipzig|Rocco Reitz|CM/CDM|Germany|🇩🇪|81|24||Reitz\nRB Leipzig|Neil El Aynaoui|CM/CDM|Morocco|🇲🇦|82|25||El Aynaoui\nRB Leipzig|Brajan Gruda|RW/CAM|Germany|🇩🇪|83|22||Gruda\nRB Leipzig|Johan Bakayoko|RW|Belgium|🇧🇪|83|23||Bakayoko\nRB Leipzig|Tidiam Gomis|LW/RW|France|🇫🇷|77|20||Gomis\nRB Leipzig|Andrija Maksimović|CAM|Serbia|🇷🇸|78|19||Maksimovic\nAtalanta|Marco Sportiello|GK|Italy|🇮🇹|76|34||Sportiello\nAtalanta|Piotr Pardel|GK|Poland|🇵🇱|74|21||Pardel\nAtalanta|Javison Idele|RB|Italy|🇮🇹|75|19||Idele\nAtalanta|Odilon Kossounou|CB/RB|Ivory Coast|🇨🇮|81|25||Kossounou\nAtalanta|Isak Hien|CB|Sweden|🇸🇪|83|27||Hien,Isak Hieno\nAtalanta|Lazar Samardžić|CAM/CM|Serbia|🇷🇸|82|24||Samardzic\nAtalanta|Nicola Zalewski|LW/LWB|Poland|🇵🇱|80|24||Zalewski\nEintracht Frankfurt|Noah Atubolu|GK|Germany|🇩🇪|84|24||Atubolu\nEintracht Frankfurt|Jens Grahl|GK|Germany|🇩🇪|73|33||Grahl\nEintracht Frankfurt|Amil Siljevic|GK|Serbia|🇷🇸|69|19||Siljevic\nEintracht Frankfurt|Elias Baum|RB/RWB|Germany|🇩🇪|78|21||Elias Baum\nEintracht Frankfurt|Lilian Brassier|CB|France|🇫🇷|79|27||Brassier\nEintracht Frankfurt|Nnamdi Collins|CB/RB|Germany|🇩🇪|80|22||Collins\nEintracht Frankfurt|Keita Kosugi|LB|Japan|🇯🇵|75|20||Kosugi\nEintracht Frankfurt|Farès Chaïbi|CAM/CM|Algeria|🇩🇿|82|23||Chaibi\nEintracht Frankfurt|Noel Aséko|CM/CDM|Germany|🇩🇪|75|20||Aseko\nEintracht Frankfurt|Ritsu Doan|RW/RM|Japan|🇯🇵|84|28||Doan\nEintracht Frankfurt|Raphael Onyedika|CDM/CM|Nigeria|🇳🇬|82|25||Onyedika\nEintracht Frankfurt|Can Uzun|CAM|Türkiye|🇹🇷|85|20||Can Uzun\nEintracht Frankfurt|Jonathan Burkardt|ST|Germany|🇩🇪|83|26||Burkardt\nEintracht Frankfurt|Younes Ebnoutalib|ST|Germany|🇩🇪|77|22||Ebnoutalib\nRed Mortar|David Seaman|GK|England|🏴|82|40||Seaman\nRed Mortar|Stuart Taylor|GK|England|🏴|73|23||Stuart Taylor\nDevilguy FC|Jordi Cruyff|CAM/LW|Netherlands|🇳🇱|75|25||Jordi Cruyff\nDevilguy FC|Jonathan Greening|CM/LM|England|🏴|72|20||Jonathan Greening\nAsva Mikza|Dida|GK|Brazil|🇧🇷|87|33||Dadini\nAsva Mikza|Gennaro Gattuso|CM/CDM|Italy|🇮🇹|86|28||Gembaro Garosso\nRe_Al Madrino|Raúl Asencio|CB|Spain|🇪🇸|81|23||Raul Asencio\nRe_Al Madrino|Dean Huijsen|CB|Spain|🇪🇸|84|21||Dean Huijsen\nRe_Al Madrino|Álvaro Carreras|LB/LWB|Spain|🇪🇸|82|23||Alvaro Carreras\nRe_Al Madrino|Brahim Díaz|CAM/RW|Morocco|🇲🇦|82|27||Brahim Diaz\nRe_Al Madrino|Rodrygo|RW/LW|Brazil|🇧🇷|85|25||Rodrygo\nRe_Al Madrino|Endrick|ST/RW|Brazil|🇧🇷|79|20||Endrick\nWSG|Gonçalo Ramos|ST|Portugal|🇵🇹|83|25||Goncalo Ramos\nWSG|João Neves|CM/CDM|Portugal|🇵🇹|88|22||Joao Neves\nBaron Zurich|Raphaël Guerreiro|LB/CM|Portugal|🇵🇹|82|32||Raphael Guerreiro\nBaron Zurich|Josip Stanišić|RB/CB|Croatia|🇭🇷|82|26||Stanisic\nBaron Zurich|Aleksandar Pavlović|CDM/CM|Germany|🇩🇪|83|22||Pavlovic\nLazio|Gustav Isaksen|RW/LW|Denmark|🇩🇰|81|25||Isaksen\nLazio|Matteo Cancellieri|RW/LW|Italy|🇮🇹|78|24||Cancellieri\nLazio|Tijjani Noslin|ST/LW|Netherlands|🇳🇱|79|27||Noslin\nLazio|Albert Gudmundsson|ST/CAM|Iceland|🇮🇸|82|29||Gudmundsson\nLazio|Luca Pellegrini|LB/LWB|Italy|🇮🇹|79|27||Luca Pellegrino\nAS Roma|Donyell Malen|ST/LW|Netherlands|🇳🇱|84|27||Donyell Malen\nAS Roma|Santiago Castro|ST|Argentina|🇦🇷|82|22||Santiago Castro\nAS Roma|Antonio Arena|ST|Italy|🇮🇹|73|17||Antonio Arena\nAS Roma|Mile Svilar|GK|Serbia|🇷🇸|85|27||Mile Svilano\nAtalanta|Marco Carnesecchi|GK|Italy|🇮🇹|86|26||Marco Carnescho\nAtalanta|Raoul Bellanova|RB/RWB|Italy|🇮🇹|83|26||Raoul Bellanovo\nAtalanta|Sead Kolasinac|CB/LB|Bosnia and Herzegovina|🇧🇦|80|33||Sead Kolaseno\nAtalanta|Davide Zappacosta|RB/RWB|Italy|🇮🇹|81|34||Davide Zappacosto\nAtalanta|Giorgio Scalvini|CB|Italy|🇮🇹|85|23||Lorenzo Scalvino\nAtalanta|Mario Pašalić|CM/CAM|Croatia|🇭🇷|84|31||Mario Pasalic\nAtalanta|Franck Kessié|CM/CDM|Ivory Coast|🇨🇮|83|29||Franck Kessie\nAtalanta|Gianluca Gaetano|CM/CAM|Italy|🇮🇹|78|26||Gianluca Gaetano\nAtalanta|Kamaldeen Sulemana|LW/RW|Ghana|🇬🇭|80|24||Sulemana\nAtalanta|Giacomo Raspadori|ST/CAM|Italy|🇮🇹|82|26||Raspadori\nAtalanta|Eljif Elmas|CM/CAM|North Macedonia|🇲🇰|81|27||Elmas\nAtalanta|Jonathan Rowe|LW/RW|England|🏴|79|23||Jonathan Rowe\nRB Leipzig|Willi Orbán|CB|Hungary|🇭🇺|84|33||Willi Orbano\nRB Leipzig|Lukas Klostermann|CB/RB|Germany|🇩🇪|81|30||Lukas Klostero\nRB Leipzig|David Raum|LB/LWB|Germany|🇩🇪|84|28||David Raumo\nRB Leipzig|Castello Lukeba|CB|France|🇫🇷|84|23||Castello Lukebo\nRB Leipzig|Nicolas Seiwald|CDM/CM|Austria|🇦🇹|83|25||Nicolas Seiwaldo\nRB Leipzig|Christoph Baumgartner|CAM/CM|Austria|🇦🇹|85|27||Christoph Baumgarto\nRB Leipzig|Assan Ouédraogo|CM/CAM|Germany|🇩🇪|82|20||Assan Ouedrago\nRB Leipzig|Antonio Nusa|LW/RW|Norway|🇳🇴|82|21||Antonio Nuso\nRB Leipzig|Maxime Estève|CB/LB|France|🇫🇷|81|24||Maxime Esteve\nRB Leipzig|Abdoul Koné|CB|France|🇫🇷|79|20||Abdoul Kone\nRB Leipzig|Christopher Nkunku|LW/CAM/ST|France|🇫🇷|84|29||Christopher Nkunku\nRB Leipzig|Marc Guiu|ST|Spain|🇪🇸|78|21||Marc Guiu\nEintracht Frankfurt|Kaua Santos|GK|Brazil|🇧🇷|82|23||Kaua Santoro\nEintracht Frankfurt|Robin Koch|CB|Germany|🇩🇪|83|30||Robin Kocho\nEintracht Frankfurt|Oscar Højlund|CM/CDM|Denmark|🇩🇰|78|22||Oscar Hojlundo\nEintracht Frankfurt|Mario Götze|CAM/CM|Germany|🇩🇪|80|34||Mario Gotzo\nEintracht Frankfurt|Ansgar Knauff|RW/LW|Germany|🇩🇪|81|24||Ansgar Knauffo\nEintracht Frankfurt|Love Arrhov|CM/CAM|Sweden|🇸🇪|74|18||Love Arrhov\nEintracht Frankfurt|Ayoube Amaimouni|RW/LW|Germany|🇩🇪|75|21||Amaimouni\nEintracht Frankfurt|Malik Pimpong|RW|Germany|🇩🇪|72|19||Malik Pimpong\nLazio|Mattia Zaccagni|LW/LM|Italy|🇮🇹|84|31||Mattia Zaccagno\nAS Roma|Paulo Dybala|CAM/SS|Argentina|🇦🇷|87|33||Paulo Dybaldo\nAS Roma|Gianluca Mancini|CB|Italy|🇮🇹|83|30||Gianluca Mancino\nAS Roma|Evan Ndicka|CB/LB|Ivory Coast|🇨🇮|82|27||Evan Ndiko\nAS Roma|Daniele Ghilardi|CB|Italy|🇮🇹|77|23||Daniele Ghilardo\nAS Roma|Matías Soulé|RW/CAM|Argentina|🇦🇷|84|24||Matias Soule\nHoffenheim|Oliver Baumann|GK|Germany|🇩🇪|82|36\nHoffenheim|Robin Hranac|CB|Czechia|🇨🇿|75|26\nHoffenheim|Sean Dulic|CB/LB|Germany|🇩🇪|72|21\nHoffenheim|Ozan Kabak|CB|Türkiye|🇹🇷|78|26\nHoffenheim|Bernardo|LB/CB|Brazil|🇧🇷|76|31\nHoffenheim|Valentin Gendrey|RB/RWB|France|🇫🇷|74|26\nHoffenheim|Albian Hajdari|CB/LB|Kosovo|🇽🇰|76|23\nHoffenheim|Koki Machida|CB|Japan|🇯🇵|78|29\nHoffenheim|Vladimir Coufal|RB/RWB|Czechia|🇨🇿|76|34\nHoffenheim|Mats Rots|LB/LWB|Netherlands|🇳🇱|72|20\nHoffenheim|Leon Avdullahu|CDM/CM|Kosovo|🇽🇰|78|22\nHoffenheim|Patrick Wimmer|RM/RW|Austria|🇦🇹|78|25\nHoffenheim|Nathan De Cat|CM/CDM|Belgium|🇧🇪|73|18\nHoffenheim|Wouter Burger|CM/CDM|Netherlands|🇳🇱|76|25\nHoffenheim|Bambase Conte|CAM/RW|Germany|🇩🇪|74|23\nHoffenheim|Alexander Prass|LM/CM|Austria|🇦🇹|76|25\nHoffenheim|Andrej Kramaric|ST/CAM|Croatia|🇭🇷|80|35\nHoffenheim|Adam Hlozek|ST/CAM|Czechia|🇨🇿|79|24\nHoffenheim|Fisnik Asllani|ST|Kosovo|🇽🇰|77|24";
  const curated = new Map();
  ROWS.trim().split('\n').forEach(line => {
    const fields = line.split('|').map(value => value.trim());
    const [club,name,position,nationality,flag,ovr,age,trait,aliases] = fields;
    if (!curated.has(club)) curated.set(club, []);
    curated.get(club).push({
      name,position,nationality,flag,ovr:Number(ovr),age:Number(age),
      trait:trait || '',aliases:aliases ? aliases.split(',').map(value => value.trim()).filter(Boolean) : []
    });
  });
  const FIRST_NAMES = ['Luca','Mateo','Elias','Noah','Milan','Theo','Alex','Rafael','Nico','Adrian',
    'Jonas','Leon','Marco','Enzo','Dario','Hugo','Kai','Sandro','Felix','Iker','Marek','Tomas',
    'Ruben','Dani','Mika','Aiden','Robin','Stefan','Victor','Andre','Yuki','Hiro','Matteo','Oscar'];
  const LAST_NAMES = ['Moretti','Silva','Novak','Rossi','Muller','Costa','Petrov','Santos','Garcia','Weber',
    'Bennett','Kovac','Fischer','Romano','Keller','Nielsen','Marin','Alves','Duarte','Meyer','Popov',
    'Kramer','Soler','Lind','Varga','Sato','Hansen','Lopes','Bauer','Ibrahim','Mori','Kaur','Dahl'];
  const POSITION_GROUPS = Object.freeze({
    GK:['GK','GK'],DEF:['CB','CB','LB','RB','LWB','RWB'],
    MID:['CDM','CM','CM','CAM','LM','RM'],FWD:['ST','ST','LW','RW','CF']
  });
  const LEAGUE_INFO = Object.freeze({
    'Premier League':['England','🏴'],'Bundesliga':['Germany','🇩🇪'],
    'Serie A':['Italy','🇮🇹'],'Ligue 1':['France','🇫🇷'],'La Liga':['Spain','🇪🇸']
  });
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const slug = value => normalize(value).replace(/\s+/g,'-') || 'club';
  const hash = value => {
    let result = 2166136261;
    for (const char of String(value)) { result ^= char.charCodeAt(0); result = Math.imul(result,16777619); }
    return result >>> 0;
  };
  const round1 = value => Math.round(Number(value) * 10) / 10;
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const starTier = ovr => ovr >= 90 ? 1 : ovr >= 88 ? .7 : ovr >= 85 ? .4 : 0;
  function targetGroupCounts(size) {
    const n = Math.max(18,Number(size) || 20);
    const def = Math.max(5,Math.round(n * .28));
    const mid = Math.max(6,Math.round(n * .34));
    return {GK:2,DEF:def,MID:mid,FWD:Math.max(4,n - 2 - def - mid)};
  }
  function playerGroup(position) {
    const p = String(position || '').split('/')[0].trim().toUpperCase();
    if (p === 'GK') return 'GK';
    if (['CB','LB','RB','LWB','RWB','LCB','RCB'].includes(p)) return 'DEF';
    if (['CDM','CM','CAM','LM','RM'].includes(p)) return 'MID';
    return 'FWD';
  }
  function calculateBaseline(players,clubName) {
    const squad = players.filter(player => String(player.club || '') === clubName);
    const sorted = [...squad].sort((a,b) => Number(b.ovr || 0) - Number(a.ovr || 0));
    const goalkeeper = sorted.find(player => /^GK/i.test(String(player.position || '')));
    const outfield = sorted.filter(player => !/^GK/i.test(String(player.position || ''))).slice(0,goalkeeper ? 10 : 11);
    const xi = goalkeeper ? [goalkeeper,...outfield] : outfield.slice(0,11);
    if (!xi.length) return 72;
    const average = xi.reduce((sum,player) => sum + Number(player.ovr || 75),0) / xi.length;
    const stars = [...xi].sort((a,b) => Number(b.ovr || 0) - Number(a.ovr || 0)).slice(0,2)
      .filter(player => starTier(Number(player.ovr || 0)) && Number(player.ovr || 0) > average + 1.5);
    const bonus = Math.min(2.5,stars.reduce((sum,player) => sum + 1.5 * starTier(Number(player.ovr || 0)),0));
    return round1(average + bonus);
  }
  function makePlayer(club,row,source) {
    const ovr = clamp(Math.round(Number(row.ovr) || 70),55,92);
    const valueNum = Math.max(1,Math.round(Math.pow(Math.max(1,ovr - 54),2) / 45 * 10) / 10);
    return {
      id:'depth-2027-' + slug(club.name) + '-' + slug(row.name),
      name:row.name,club:club.name,position:row.position,nationality:row.nationality,flag:row.flag,
      ovr,valueNum,valueLabel:String(valueNum) + 'M',matches:0,goals:0,assists:0,
      age:clamp(Number(row.age) || 22,17,40),
      status:ovr >= 88 ? 'Siêu sao' : ovr >= 82 ? 'Trụ cột' : ovr >= 76 ? 'Xoay tua' : 'Dự bị',
      trophies:[],bio:'Bổ sung chiều sâu đội hình theo ' + (source.source || 'dữ liệu đội hình') + '.',
      trait:row.trait || '',transfers:[{m:7,y:2026,club:club.name,value:valueNum}],
      rosterSource:source.source || 'FOOTMOT squad-depth expansion',rosterSeason:source.era || '2026/27',
      ...(Number(row.age) <= 21 ? {potential:Math.min(92,ovr + 5)} : {})
    };
  }
  function makeGenericPlayer(club,index,players) {
    const seed = hash(club.name + ':depth:' + index);
    const roster = players.filter(player => String(player.club || '') === club.name);
    const counts = {GK:0,DEF:0,MID:0,FWD:0};
    roster.forEach(player => counts[playerGroup(player.position)]++);
    const targets = targetGroupCounts(TARGET_SIZE[club.name] || 20);
    const group = Object.keys(targets).sort((a,b) => (targets[b] - counts[b]) - (targets[a] - counts[a]))[0];
    const options = POSITION_GROUPS[group] || POSITION_GROUPS.MID;
    const position = options[(counts[group] + index) % options.length];
    const first = FIRST_NAMES[seed % FIRST_NAMES.length];
    const last = LAST_NAMES[(seed >>> 8) % LAST_NAMES.length];
    const name = first + ' ' + last;
    const target = TARGET_POWER[club.name] || 76;
    const variance = (seed >>> 16) % 7;
    const ovr = clamp(Math.round(target - 8 + variance - 3),60,84);
    const info = LEAGUE_INFO[club.domesticLeague] || ['Quốc tế','🌍'];
    const age = 18 + ((seed >>> 22) % 16);
    return {name,position,nationality:info[0],flag:info[1],ovr,age,trait:'',aliases:[]};
  }
  function apply(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.players) || !Array.isArray(snapshot.clubs) ||
        !snapshot.season || typeof snapshot.season !== 'object' || Array.isArray(snapshot.season)) {
      throw new TypeError('Roster-depth migration requires valid players, clubs and season data.');
    }
    const {players,clubs,season} = snapshot;
    if (Number(season.rosterDepthVersion || 0) < VERSION) {
      const retiredClub = clubs.find(club => club.name === 'Dortmund');
      const replacementClub = clubs.find(club => club.name === 'Hoffenheim');
      if (retiredClub && !replacementClub) retiredClub.name = 'Hoffenheim';
      else if (retiredClub && replacementClub) {
        players.forEach(player => { if (player.club === 'Dortmund') player.club = 'Hoffenheim'; });
        if (Array.isArray(retiredClub.h2h)) {
          replacementClub.h2h = [...(replacementClub.h2h || []), ...retiredClub.h2h];
        }
        clubs.splice(clubs.indexOf(retiredClub),1);
      }
      players.forEach(player => { if (player.club === 'Dortmund') player.club = 'Hoffenheim'; });
      clubs.forEach(club => (club.h2h || []).forEach(match => {
        if (match.opponent === 'Dortmund') match.opponent = 'Hoffenheim';
      }));
      Object.values(season.standings || {}).forEach(table => {
        if (Array.isArray(table)) table.forEach(row => {
          if (row.club === 'Dortmund') row.club = 'Hoffenheim';
        });
      });
      if (season.teamPowerMods && Object.prototype.hasOwnProperty.call(season.teamPowerMods,'Dortmund')) {
        if (!Object.prototype.hasOwnProperty.call(season.teamPowerMods,'Hoffenheim')) {
          season.teamPowerMods.Hoffenheim = season.teamPowerMods.Dortmund;
        }
        delete season.teamPowerMods.Dortmund;
      }
    }
    if (Number(season.rosterDepthVersion || 0) >= VERSION) return {changed:false,version:VERSION,playersAdded:0};
    const ids = new Set(players.map(player => String(player.id ?? '')).filter(Boolean));
    const names = new Set(players.map(player => normalize(player.name)).filter(Boolean));
    const rosterBefore = {};
    const rosterAfter = {};
    let playersAdded = 0,curatedAdded = 0,generatedAdded = 0;
    for (const club of clubs) {
      const clubName = String(club.name || '');
      const targetSize = TARGET_SIZE[clubName];
      if (!targetSize) continue;
      rosterBefore[clubName] = players.filter(player => player.club === clubName).length;
      const identity = IDENTITY[clubName];
      if (identity) {
        club.realWorldIdentity = identity.team;
        club.rosterEra = identity.era;
        club.rosterSource = identity.source;
      }
      if (!club.domesticLeague && clubName === 'Brock & Saga') club.domesticLeague = 'Bundesliga';
      // Rank curated additions by player quality before filling the remaining slots.
      // This avoids early reserve entries consuming the limited one-time add slots
      // when a club already has an incomplete or mislabelled legacy XI.
      const entries = [...(curated.get(clubName) || [])].sort((a,b) =>
        Number(b.ovr || 0) - Number(a.ovr || 0) ||
        String(a.name).localeCompare(String(b.name))
      );
      for (const row of entries) {
        if (players.filter(player => player.club === clubName).length >= targetSize) break;
        const candidates = [row.name,...(row.aliases || [])].map(normalize).filter(Boolean);
        if (candidates.some(name => names.has(name))) continue;
        const profile = makePlayer(club,row,identity || {source:'FotMob 2026/27',era:'2026/27'});
        if (ids.has(profile.id)) continue;
        players.push(profile);ids.add(profile.id);names.add(normalize(profile.name));
        playersAdded++;curatedAdded++;
      }
      let genericIndex = 0;
      while (players.filter(player => player.club === clubName).length < targetSize) {
        const row = makeGenericPlayer(club,genericIndex,players);
        const profile = makePlayer(club,row,{source:'deterministic AI-generated depth',era:'generated squad depth'});
        genericIndex++;
        if (ids.has(profile.id) || names.has(normalize(profile.name))) {
          if (genericIndex > targetSize * 10) break;
          continue;
        }
        players.push(profile);ids.add(profile.id);names.add(normalize(profile.name));
        playersAdded++;generatedAdded++;
        if (genericIndex > targetSize * 10) break;
      }
      const actualCount = players.filter(player => player.club === clubName).length;
      rosterAfter[clubName] = actualCount;
      club.size = actualCount;
      const targetPower = TARGET_POWER[clubName];
      if (Number.isFinite(targetPower)) {
        const baseline = calculateBaseline(players,clubName);
        const seasonMod = Number(season.teamPowerMods?.[clubName] || 0);
        const strengthMod = Number(club.strengthMod || 0);
        club.tprOffset = round1(targetPower - baseline - seasonMod - strengthMod);
      }
    }
    season.rosterDepthVersion = VERSION;
    season.rosterDepthMigration = {
      version:VERSION,playersAdded,curatedAdded,generatedAdded,rosterBefore,rosterAfter,
      targets:Object.assign({},TARGET_POWER)
    };
    return {changed:true,version:VERSION,playersAdded,curatedAdded,generatedAdded,rosterBefore,rosterAfter};
  }
  return Object.freeze({version:VERSION,apply,calculateBaseline,TARGET_SIZE,TARGET_POWER,IDENTITY,normalizeName:normalize});
});