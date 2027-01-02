/**
 * Every action, for execute(): DevFlow's own, then each module's. The background imports this file; pages load it at the
 * first change (or once they are idle). They are registered whether a module is on or not: undo and the backup need what they know.
 */
import '@devflow/core/actions/all'
import './set'
import '../routine/actions/routine'
import '../routine/actions/timer'
import '../routine/actions/planDay'
import '../routine/actions/journal'
import '../routine/actions/autoHabits'
import '../expenses/actions/expenses'
import '../expenses/actions/import'
import '../expenses/actions/loans'
import '../expenses/actions/monthly'
import '../expenses/actions/vault'
import '../passwords/actions/passwords'
