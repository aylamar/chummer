// SPDX-License-Identifier: GPL-3.0-or-later
// Chummer Web oracle: copied into Chummer.Tests by .github/workflows/chummer-oracle.yml and run
// with the pinned Chummer5a build. For every .chum5 in the input folders it loads the character
// the way Chummer does, then writes what Chummer computes for it: attribute totals, skill pools
// and costs, derived values, weapon numbers, item costs and the creation totals. The Chummer Web
// golden test (packages/chum5/src/oracle.test.ts) compares the engine with these files.
//
// Input folders come from CHUMMER_ORACLE_INPUT (separated by ';'), the output folder from
// CHUMMER_ORACLE_OUTPUT. Each output file is <folder name>/<file name>.xml.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using Chummer.Backend.Attributes;
using Chummer.Backend.Equipment;
using Chummer.Backend.Skills;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Chummer.Tests
{
    [TestClass]
    public class ChummerWebOracle
    {
        public TestContext TestContext { get; set; }

        private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;

        [TestMethod, Timeout(40 * 60 * 1000, CooperativeCancellation = true)]
        public void DumpComputedValues()
        {
            string strInputs = Environment.GetEnvironmentVariable("CHUMMER_ORACLE_INPUT");
            string strOutput = Environment.GetEnvironmentVariable("CHUMMER_ORACLE_OUTPUT");
            if (string.IsNullOrEmpty(strInputs) || string.IsNullOrEmpty(strOutput))
                Assert.Inconclusive("CHUMMER_ORACLE_INPUT and CHUMMER_ORACLE_OUTPUT are not set.");
            int intFailed = 0;
            Directory.CreateDirectory(strOutput);
            string strLog = Path.Combine(strOutput, "progress.log");
            foreach (string strInput in strInputs.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                DirectoryInfo objInput = new DirectoryInfo(strInput);
                string strOut = Path.Combine(strOutput, objInput.Name);
                Directory.CreateDirectory(strOut);
                foreach (FileInfo objFile in objInput.GetFiles("*.chum5").OrderBy(x => x.Name, StringComparer.Ordinal))
                {
                    string strTarget = Path.Combine(strOut, Path.GetFileNameWithoutExtension(objFile.Name) + ".xml");
                    DateTime datStart = DateTime.UtcNow;
                    string strResult = "ok";
                    try
                    {
                        // The synchronous load, as Chummer's own load tests use it, on a pool thread
                        // so that Chummer's locks never wait on the test thread. A load that takes
                        // more than 90 seconds is given up (the run has some 250 files).
                        Character objCharacter;
                        using (CancellationTokenSource objTimeout = CancellationTokenSource.CreateLinkedTokenSource(TestContext.CancellationToken))
                        {
                            Task<Character> tskLoad = Task.Run(() => UnitTestUtils.LoadCharacter(objFile, token: objTimeout.Token));
                            if (!tskLoad.Wait(TimeSpan.FromSeconds(90)))
                            {
                                objTimeout.Cancel();
                                throw new TimeoutException("Loading took more than 90 seconds.");
                            }
                            objCharacter = tskLoad.Result;
                        }
                        try
                        {
                            using (XmlWriter objWriter = XmlWriter.Create(strTarget, new XmlWriterSettings { Indent = true, Encoding = new UTF8Encoding(false) }))
                                Dump(objCharacter, objFile.Name, objWriter);
                        }
                        finally
                        {
                            objCharacter.Dispose();
                        }
                    }
                    catch (Exception e)
                    {
                        intFailed++;
                        Console.WriteLine("Could not dump " + objFile.FullName + ": " + e);
                        File.WriteAllText(strTarget + ".error.txt", e.ToString());
                        strResult = e.GetBaseException().GetType().Name;
                    }
                    File.AppendAllText(strLog, string.Format(Invariant, "{0:F1}s {1} {2}{3}",
                        (DateTime.UtcNow - datStart).TotalSeconds, strResult, objFile.FullName, Environment.NewLine));
                }
            }
            Console.WriteLine("Oracle written to " + strOutput + (intFailed > 0 ? ", " + intFailed + " failed" : string.Empty));
        }

        private static string Num(decimal d) => d.ToString(Invariant);
        private static string Num(int i) => i.ToString(Invariant);

        private static void Value(XmlWriter w, string strName, string strValue) => w.WriteElementString(strName, strValue ?? string.Empty);

        /// <summary>Write one value, or an error element when Chummer throws computing it.</summary>
        private static void Safe(XmlWriter w, string strName, Func<string> funcValue)
        {
            string strValue;
            try
            {
                strValue = funcValue();
            }
            catch (Exception e)
            {
                w.WriteStartElement(strName);
                w.WriteAttributeString("error", e.GetType().Name + ": " + e.Message);
                w.WriteEndElement();
                return;
            }
            Value(w, strName, strValue);
        }

        private static void Dump(Character c, string strFileName, XmlWriter w)
        {
            w.WriteStartDocument();
            w.WriteStartElement("oracle");
            Value(w, "file", strFileName);
            Value(w, "name", c.Name);
            Value(w, "created", c.Created ? "True" : "False");
            Value(w, "settings", c.Settings?.Name);
            Value(w, "buildmethod", c.Settings?.BuildMethod.ToString());

            w.WriteStartElement("attributes");
            foreach (CharacterAttrib a in c.AttributeSection.AttributeList.Concat(c.AttributeSection.SpecialAttributeList))
            {
                w.WriteStartElement("attribute");
                Value(w, "abbrev", a.Abbrev);
                Safe(w, "base", () => Num(a.Base));
                Safe(w, "karma", () => Num(a.Karma));
                Safe(w, "value", () => Num(a.Value));
                Safe(w, "totalvalue", () => Num(a.TotalValue));
                Safe(w, "totalmaximum", () => Num(a.TotalMaximum));
                Safe(w, "karmacost", () => Num(a.TotalKarmaCost));
                Safe(w, "prioritypoints", () => Num(a.SpentPriorityPoints));
                w.WriteEndElement();
            }
            w.WriteEndElement();

            w.WriteStartElement("derived");
            Safe(w, "essence", () => Num(c.Essence()));
            Safe(w, "initiativevalue", () => Num(c.InitiativeValue));
            Safe(w, "initiativedice", () => Num(c.InitiativeDice));
            Safe(w, "physicalcm", () => Num(c.PhysicalCM));
            Safe(w, "stuncm", () => Num(c.StunCM));
            Safe(w, "cmoverflow", () => Num(c.CMOverflow));
            Safe(w, "cmthreshold", () => Num(c.CMThreshold));
            Safe(w, "limitphysical", () => Num(c.LimitPhysical));
            Safe(w, "limitmental", () => Num(c.LimitMental));
            Safe(w, "limitsocial", () => Num(c.LimitSocial));
            Safe(w, "limitastral", () => Num(c.LimitAstral));
            Safe(w, "armor", () => Num(c.TotalArmorRating));
            Safe(w, "composure", () => Num(c.Composure));
            Safe(w, "judgeintentions", () => Num(c.JudgeIntentions));
            Safe(w, "memory", () => Num(c.Memory));
            Safe(w, "liftandcarry", () => Num(c.LiftAndCarry));
            Safe(w, "surprise", () => Num(c.Surprise));
            w.WriteEndElement();

            w.WriteStartElement("skills");
            foreach (Skill s in c.SkillsSection.Skills)
                DumpSkill(w, "skill", s);
            foreach (KnowledgeSkill s in c.SkillsSection.KnowledgeSkills)
                DumpSkill(w, "knowledgeskill", s);
            foreach (SkillGroup g in c.SkillsSection.SkillGroups)
            {
                w.WriteStartElement("skillgroup");
                Value(w, "name", g.Name);
                Safe(w, "karmacost", () => Num(g.CurrentKarmaCost));
                Safe(w, "spcost", () => Num(g.CurrentSpCost));
                w.WriteEndElement();
            }
            w.WriteEndElement();

            w.WriteStartElement("qualities");
            Safe(w, "positivekarma", () => Num(c.PositiveQualityKarma));
            Safe(w, "negativekarma", () => Num(c.NegativeQualityKarma));
            Safe(w, "positivelimitkarma", () => Num(c.PositiveQualityLimitKarma));
            Safe(w, "negativelimitkarma", () => Num(c.NegativeQualityLimitKarma));
            w.WriteEndElement();

            w.WriteStartElement("weapons");
            foreach (Weapon o in c.Weapons)
            {
                w.WriteStartElement("weapon");
                Value(w, "guid", o.InternalId);
                Value(w, "name", o.Name);
                Safe(w, "dicepool", () => Num(o.GetDicePool()));
                Safe(w, "damage", () => o.CalculatedDamage(Invariant, GlobalSettings.DefaultLanguage));
                Safe(w, "ap", () => o.TotalAP(Invariant, GlobalSettings.DefaultLanguage));
                Safe(w, "accuracy", () => Num(o.GetTotalAccuracy()));
                w.WriteEndElement();
            }
            w.WriteEndElement();

            w.WriteStartElement("costs");
            foreach (Gear o in c.Gear)
                Cost(w, "gear", o.InternalId, o.Name, () => o.TotalCost);
            foreach (Cyberware o in c.Cyberware)
                Cost(w, "cyberware", o.InternalId, o.Name, () => o.TotalCost);
            foreach (Weapon o in c.Weapons)
                Cost(w, "weapon", o.InternalId, o.Name, () => o.TotalCost);
            foreach (Armor o in c.Armor)
                Cost(w, "armor", o.InternalId, o.Name, () => o.TotalCost);
            foreach (Vehicle o in c.Vehicles)
                Cost(w, "vehicle", o.InternalId, o.Name, () => o.TotalCost);
            foreach (Lifestyle o in c.Lifestyles)
                Cost(w, "lifestyle", o.InternalId, o.Name, () => o.TotalCost);
            foreach (Drug o in c.Drugs)
                Cost(w, "drug", o.InternalId, o.Name, () => o.TotalCost);
            w.WriteEndElement();

            w.WriteStartElement("totals");
            Safe(w, "karma", () => Num(c.Karma));
            Safe(w, "nuyen", () => Num(c.Nuyen));
            Safe(w, "totalstartingnuyen", () => Num(c.TotalStartingNuyen));
            Safe(w, "contactpoints", () => Num(c.ContactPoints));
            if (!c.Created)
                Safe(w, "nuyenleft", () => Num(c.CalculateNuyenCreateMode().Item1));
            w.WriteEndElement();

            w.WriteEndElement();
            w.WriteEndDocument();
        }

        private static void DumpSkill(XmlWriter w, string strTag, Skill s)
        {
            w.WriteStartElement(strTag);
            Value(w, "guid", s.InternalId);
            Value(w, "name", s.Name);
            Value(w, "key", s.DictionaryKey);
            Safe(w, "rating", () => Num(s.Rating));
            Safe(w, "totalbaserating", () => Num(s.TotalBaseRating));
            Safe(w, "pool", () => Num(s.Pool));
            Safe(w, "karmacost", () => Num(s.CurrentKarmaCost));
            Safe(w, "spcost", () => Num(s.CurrentSpCost));
            w.WriteEndElement();
        }

        private static void Cost(XmlWriter w, string strKind, string strId, string strName, Func<decimal> funcCost)
        {
            w.WriteStartElement("item");
            Value(w, "kind", strKind);
            Value(w, "guid", strId);
            Value(w, "name", strName);
            Safe(w, "totalcost", () => Num(funcCost()));
            w.WriteEndElement();
        }
    }
}
