// Executável de teste no macOS. Usa somente o modelo local e ignora instruções de ferramentas.
import Foundation
import FoundationModels

let modelo = SystemLanguageModel.default
guard modelo.isAvailable, CommandLine.arguments.count == 3 else { exit(2) }
let comando = CommandLine.arguments[1]
let entrada = CommandLine.arguments[2]
if comando == "tokens" {
    let texto = try String(contentsOfFile: entrada, encoding: .utf8)
    print(try await modelo.tokenCount(for: Prompt(texto)))
} else if comando == "-p" {
    let sessao = LanguageModelSession(model: modelo)
    let resposta = try await sessao.respond(to: entrada, options: GenerationOptions(samplingMode: .greedy, maximumResponseTokens: 48))
    print(resposta.content)
} else { exit(2) }
