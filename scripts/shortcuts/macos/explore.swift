// Erkundung (macOS): Klassen und Methoden der Kurzbefehle-Frameworks ausgeben.
import Foundation
import ObjectiveC

for fw in ["WorkflowKit", "ActionKit", "WorkflowEditor"] {
  let p = "/System/Library/PrivateFrameworks/\(fw).framework/\(fw)"
  print("dlopen \(fw):", dlopen(p, RTLD_NOW) != nil)
}
func methods(_ cls: AnyClass?, meta: Bool) -> [String] {
  guard let c = cls else { return [] }
  var n: UInt32 = 0
  let target: AnyClass = meta ? object_getClass(c)! : c
  guard let list = class_copyMethodList(target, &n) else { return [] }
  return (0..<Int(n)).map { (meta ? "+" : "-") + NSStringFromSelector(method_getName(list[$0])) }.sorted()
}
let names = ["WFAction", "WFWorkflow", "WFParameter", "WFWorkflowFile", "WFActionRegistry", "WFWorkflowRecord", "WFSharedShortcut", "WFParameterState", "WFGetFileAction", "WFSaveFileAction", "WFFileStorageService", "WFWorkflowController", "WFWorkflowRunner", "WFShortcutExtractor", "WFWorkflowFileDescriptor", "WFDatabase"]
for name in names {
  guard let c = NSClassFromString(name) else { print("## \(name): fehlt"); continue }
  print("## \(name) : \(String(describing: class_getSuperclass(c)))")
  print((methods(c, meta: true) + methods(c, meta: false)).joined(separator: "\n"))
}
// alle Klassen mit bestimmten Wörtern
var count: UInt32 = 0
if let all = objc_copyClassList(&count) {
  let hits = (0..<Int(count)).map { NSStringFromClass(all[$0]) }.filter { $0.hasPrefix("WF") && ($0.contains("File") || $0.contains("Document") || $0.contains("Workflow") || $0.contains("Registry") || $0.contains("Missing") || $0.contains("Validat")) }.sorted()
  print("## Klassen (\(hits.count))"); print(hits.joined(separator: "\n"))
}
